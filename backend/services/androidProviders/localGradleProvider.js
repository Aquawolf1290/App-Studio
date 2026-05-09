import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  getLocalArtifactPath,
  buildLocalArtifactUrl
} from '../androidBuildProviderService.js';
import {
  runCommand,
  getNpmArgs,
  getNpmCommand,
  getNpxArgs,
  getNpxCommand,
  sanitizeLogs
} from '../androidBuildRuntime.js';
import { ensureSigningConfig } from '../androidSigningService.js';

export async function runLocalGradleBuild({ jobId, type, projectDir, outputRoot, publicBaseUrl, appProfile }) {
  const sdkRoot = process.env.ANDROID_SDK_ROOT || process.env.ANDROID_HOME;
  if (!sdkRoot) {
    return {
      status: 'not_configured',
      message: 'Dedicated Android worker needs ANDROID_SDK_ROOT or ANDROID_HOME.',
      artifactUrl: null,
      buildDetailsUrl: null
    };
  }

  const env = {
    ...process.env,
    ANDROID_SDK_ROOT: sdkRoot,
    ANDROID_HOME: process.env.ANDROID_HOME || sdkRoot,
    JAVA_HOME: process.env.JAVA_HOME || 'C:\\Program Files\\Java\\jdk-17',
    CI: process.env.CI || '1',
    NODE_ENV: process.env.NODE_ENV || 'production'
  };

  const stagedProjectDir = await prepareBuildWorkspace({ jobId, type, projectDir });

  const installResult = await maybeInstallDependencies(stagedProjectDir, env);
  if (installResult && installResult.code !== 0) {
    return buildFailure('Failed to install mobile app dependencies for local Android build.', installResult);
  }

  const prebuildResult = await runCommand(
    getNpxCommand(),
    getNpxArgs(['expo', 'prebuild', '--platform', 'android', '--no-install']),
    stagedProjectDir,
    env
  );
  if (prebuildResult.code !== 0) {
    return buildFailure('Failed to prepare the native Android project.', prebuildResult);
  }

  await writeLocalProperties(stagedProjectDir, sdkRoot);
  const signingConfig = await ensureSigningConfig({ appProfile });
  await optimizeAndroidProject(stagedProjectDir, signingConfig);

  const gradleTask = type === 'aab' ? 'bundleRelease' : 'assembleRelease';
  const gradlew = process.platform === 'win32' ? 'gradlew.bat' : './gradlew';
  const gradleArgs = process.platform === 'win32' ? ['/c', gradlew, gradleTask] : [gradleTask];
  const gradleResult = await runCommand(
    process.platform === 'win32' ? 'cmd.exe' : gradlew,
    process.platform === 'win32' ? gradleArgs : [gradleTask],
    path.join(stagedProjectDir, 'android'),
    env
  );

  if (gradleResult.code !== 0) {
    return buildFailure('Dedicated Android worker failed while running Gradle.', gradleResult);
  }

  const builtArtifact = type === 'aab'
    ? path.join(stagedProjectDir, 'android', 'app', 'build', 'outputs', 'bundle', 'release', 'app-release.aab')
    : path.join(stagedProjectDir, 'android', 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk');

  const artifactTarget = getLocalArtifactPath({ outputRoot, type });
  await fs.mkdir(path.dirname(artifactTarget), { recursive: true });
  await fs.copyFile(builtArtifact, artifactTarget);

  const artifactUrl = buildLocalArtifactUrl({
    publicBaseUrl,
    jobId,
    relativeArtifactPath: path.relative(outputRoot, artifactTarget)
  });

  return {
    buildId: `local-${type}-${Date.now()}`,
    status: 'finished',
    message: type === 'aab' ? 'Play Store AAB is ready to download.' : 'Android APK is ready to download.',
    artifactUrl,
    buildDetailsUrl: null,
    raw: {
      provider: 'local-gradle',
      task: gradleTask,
      signing: signingConfig.generated ? 'generated-upload-key' : 'env-signing-config'
    }
  };
}

function buildFailure(message, commandResult) {
  return {
    status: 'failed',
    message,
    artifactUrl: null,
    buildDetailsUrl: null,
    logs: sanitizeLogs(`${commandResult.stdout}\n${commandResult.stderr}`)
  };
}

async function maybeInstallDependencies(projectDir, env) {
  try {
    await fs.access(path.join(projectDir, 'node_modules'));
    return null;
  } catch {
    return runCommand(
      getNpmCommand(),
      getNpmArgs(['install', '--no-fund', '--no-audit']),
      projectDir,
      env
    );
  }
}

async function writeLocalProperties(projectDir, sdkRoot) {
  const localPropertiesPath = path.join(projectDir, 'android', 'local.properties');
  const escaped = String(sdkRoot).replace(/\\/g, '\\\\');
  await fs.writeFile(localPropertiesPath, `sdk.dir=${escaped}\n`, 'utf8');
}

async function prepareBuildWorkspace({ jobId, type, projectDir }) {
  const workspaceRoot = process.env.ANDROID_BUILD_WORK_ROOT || path.join(os.tmpdir(), 'w2a-builds');
  const safeJobId = String(jobId || 'job').replace(/[^a-z0-9]/gi, '').slice(0, 12) || 'job';
  const stageDir = path.join(workspaceRoot, `${safeJobId}-${type}`);
  await fs.rm(stageDir, { recursive: true, force: true });
  await fs.mkdir(path.dirname(stageDir), { recursive: true });
  await fs.cp(projectDir, stageDir, { recursive: true, force: true });
  await fs.rm(path.join(stageDir, 'node_modules'), { recursive: true, force: true });
  await fs.rm(path.join(stageDir, 'android'), { recursive: true, force: true });
  await fs.rm(path.join(stageDir, 'ios'), { recursive: true, force: true });
  await fs.rm(path.join(stageDir, '.expo'), { recursive: true, force: true });
  return stageDir;
}

async function optimizeAndroidProject(projectDir, signingConfig) {
  const gradlePropertiesPath = path.join(projectDir, 'android', 'gradle.properties');
  let gradleProperties = await fs.readFile(gradlePropertiesPath, 'utf8');

  gradleProperties = replaceGradleProperty(gradleProperties, 'newArchEnabled', 'false');
  gradleProperties = replaceGradleProperty(gradleProperties, 'reactNativeArchitectures', 'arm64-v8a');
  gradleProperties = replaceGradleProperty(
    gradleProperties,
    'org.gradle.jvmargs',
    '-Xmx3072m -XX:MaxMetaspaceSize=768m -Dfile.encoding=UTF-8'
  );

  await fs.writeFile(gradlePropertiesPath, gradleProperties, 'utf8');

  await writeKeystoreProperties(projectDir, signingConfig);
  await patchAppBuildGradle(projectDir);
}

function replaceGradleProperty(contents, key, value) {
  const pattern = new RegExp(`^${escapeRegExp(key)}=.*$`, 'm');
  if (pattern.test(contents)) {
    return contents.replace(pattern, `${key}=${value}`);
  }
  return `${contents.trim()}\n${key}=${value}\n`;
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function writeKeystoreProperties(projectDir, signingConfig) {
  const keystorePropertiesPath = path.join(projectDir, 'android', 'keystore.properties');
  const contents = [
    `storeFile=${String(signingConfig.storeFile).replace(/\\/g, '\\\\')}`,
    `storePassword=${signingConfig.storePassword}`,
    `keyAlias=${signingConfig.keyAlias}`,
    `keyPassword=${signingConfig.keyPassword}`
  ].join('\n');
  await fs.writeFile(keystorePropertiesPath, `${contents}\n`, 'utf8');
}

async function patchAppBuildGradle(projectDir) {
  const buildGradlePath = path.join(projectDir, 'android', 'app', 'build.gradle');
  let buildGradle = await fs.readFile(buildGradlePath, 'utf8');

  if (!buildGradle.includes('keystorePropertiesFile')) {
    buildGradle = buildGradle.replace(
      "def projectRoot = rootDir.getAbsoluteFile().getParentFile().getAbsolutePath()\n",
      [
        "def projectRoot = rootDir.getAbsoluteFile().getParentFile().getAbsolutePath()",
        "def keystorePropertiesFile = rootProject.file('keystore.properties')",
        'def keystoreProperties = new Properties()',
        "if (keystorePropertiesFile.exists()) {",
        "    keystoreProperties.load(new FileInputStream(keystorePropertiesFile))",
        '}',
        ''
      ].join('\n')
    );
  }

  buildGradle = buildGradle.replace(
    /signingConfigs\s*\{\s*debug\s*\{[\s\S]*?\}\s*\}/m,
    [
      'signingConfigs {',
      '        debug {',
      "            storeFile file('debug.keystore')",
      "            storePassword 'android'",
      "            keyAlias 'androiddebugkey'",
      "            keyPassword 'android'",
      '        }',
      '        release {',
      '            if (keystorePropertiesFile.exists()) {',
      "                storeFile file(keystoreProperties['storeFile'])",
      "                storePassword keystoreProperties['storePassword']",
      "                keyAlias keystoreProperties['keyAlias']",
      "                keyPassword keystoreProperties['keyPassword']",
      '            }',
      '        }',
      '    }'
    ].join('\n')
  );

  buildGradle = buildGradle.replace(
    /release\s*\{[\s\S]*?signingConfig signingConfigs\.debug/m,
    (match) => match.replace('signingConfig signingConfigs.debug', 'signingConfig signingConfigs.release')
  );

  await fs.writeFile(buildGradlePath, buildGradle, 'utf8');
}
