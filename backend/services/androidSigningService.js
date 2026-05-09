import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runCommand, sanitizeLogs } from './androidBuildRuntime.js';
import { getAppProfileByKey, saveAppProfile } from './appProfileService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..', '..');
const signingRoot = path.join(projectRoot, 'backend', 'data', 'signing');

export async function ensureSigningConfig({ appProfile }) {
  if (hasEnvSigningConfig()) {
    return {
      storeFile: process.env.ANDROID_KEYSTORE_PATH,
      storePassword: process.env.ANDROID_KEYSTORE_PASSWORD,
      keyAlias: process.env.ANDROID_KEY_ALIAS,
      keyPassword: process.env.ANDROID_KEY_PASSWORD,
      generated: false
    };
  }

  const registryProfile = appProfile?.appKey ? await getAppProfileByKey(appProfile.appKey) : null;
  const existing = registryProfile?.signing || appProfile?.signing;
  if (existing?.storeFile && existing?.storePassword && existing?.keyAlias && existing?.keyPassword) {
    return existing;
  }

  const generated = await createUploadKeystore({ appProfile });
  await saveAppProfile({
    ...appProfile,
    signing: generated
  });
  return generated;
}

function hasEnvSigningConfig() {
  return Boolean(
    process.env.ANDROID_KEYSTORE_PATH &&
    process.env.ANDROID_KEYSTORE_PASSWORD &&
    process.env.ANDROID_KEY_ALIAS &&
    process.env.ANDROID_KEY_PASSWORD
  );
}

async function createUploadKeystore({ appProfile }) {
  const safePackage = String(appProfile?.androidPackage || 'com.generated.app').replace(/[^a-z0-9.]/gi, '');
  const appDir = path.join(signingRoot, safePackage);
  const storeFile = path.join(appDir, 'upload-keystore.jks');
  const storePassword = randomSecret(20);
  const keyPassword = randomSecret(20);
  const keyAlias = 'upload';
  const javaHome = process.env.JAVA_HOME || 'C:\\Program Files\\Java\\jdk-17';
  const keytool = process.platform === 'win32'
    ? path.join(javaHome, 'bin', 'keytool.exe')
    : path.join(javaHome, 'bin', 'keytool');

  await fs.mkdir(appDir, { recursive: true });
  await fs.rm(storeFile, { force: true });

  const dname = [
    `CN=${escapeDName(appProfile?.appName || 'Generated App')}`,
    'OU=WebsiteToApp',
    'O=WebsiteToApp',
    'L=Remote',
    'S=Remote',
    'C=US'
  ].join(',');

  const result = await runCommand(
    keytool,
    [
      '-genkeypair',
      '-v',
      '-storetype',
      'PKCS12',
      '-keystore',
      storeFile,
      '-alias',
      keyAlias,
      '-storepass',
      storePassword,
      '-keypass',
      keyPassword,
      '-keyalg',
      'RSA',
      '-keysize',
      '2048',
      '-validity',
      '9125',
      '-dname',
      dname
    ],
    appDir,
    { ...process.env, JAVA_HOME: javaHome }
  );

  if (result.code !== 0) {
    const error = new Error(`Failed to generate Android upload key.\n${sanitizeLogs(`${result.stdout}\n${result.stderr}`)}`);
    error.status = 500;
    throw error;
  }

  return {
    storeFile,
    storePassword,
    keyAlias,
    keyPassword,
    generated: true,
    createdAt: new Date().toISOString()
  };
}

function escapeDName(value) {
  return String(value || '').replace(/[,"+<>;=]/g, ' ');
}

function randomSecret(length) {
  return crypto.randomBytes(Math.ceil(length / 2)).toString('hex').slice(0, length);
}
