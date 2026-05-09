import { createAgentMemory } from './memory.js';
import { runWebsiteAnalyzerAgent } from './websiteAnalyzerAgent.js';
import { runConversionModeAgent } from './conversionModeAgent.js';
import { runStructureGeneratorAgent } from './structureGeneratorAgent.js';
import { runUiMapperAgent } from './uiMapperAgent.js';
import { runCodeGeneratorAgent } from './codeGeneratorAgent.js';
import { runPwaGeneratorAgent } from './pwaGeneratorAgent.js';
import { runOptimizationAgent } from './optimizationAgent.js';

export async function runSupervisorPipeline({ url, publicBaseUrl, appProfile, builderConfig }) {
  const memory = createAgentMemory();
  const steps = [];

  const analysis = await runStep(steps, 'website-analyzer', () =>
    runWebsiteAnalyzerAgent({ url, memory })
  );
  const conversionProfile = await runStep(steps, 'conversion-mode-selector', () =>
    runConversionModeAgent({ analysis, memory })
  );
  const structure = await runStep(steps, 'structure-generator', () =>
    runStructureGeneratorAgent({ analysis, conversionProfile, builderConfig, memory })
  );
  const ui = await runStep(steps, 'ui-mapper', () =>
    runUiMapperAgent({ analysis, structure, conversionProfile, memory })
  );
  const mobileApp = await runStep(steps, 'code-generator', () =>
    runCodeGeneratorAgent({ analysis, structure, ui, conversionProfile, builderConfig, memory, publicBaseUrl, appProfile })
  );
  const pwa = await runStep(steps, 'pwa-generator', () =>
    runPwaGeneratorAgent({ analysis, structure, memory })
  );
  const optimization = await runStep(steps, 'optimization-agent', () =>
    runOptimizationAgent({ analysis, structure, ui, conversionProfile, memory })
  );

  return {
    supervisor: {
      pattern: 'User Input -> Supervisor Agent -> Sub Agents -> Tools -> Output',
      steps
    },
    analysis,
    builderConfig: normalizeBuilderConfig(builderConfig),
    conversionProfile,
    structure,
    ui,
    mobileApp,
    pwa,
    optimization
  };
}

function normalizeBuilderConfig(builderConfig = {}) {
  return {
    appName: builderConfig.appName || null,
    theme: builderConfig.theme || null,
    shell: builderConfig.shell || null,
    navigation: builderConfig.navigation || [],
    plugins: builderConfig.plugins || {}
  };
}

async function runStep(steps, name, task) {
  const startedAt = new Date().toISOString();
  const output = await task();
  steps.push({ name, startedAt, completedAt: new Date().toISOString() });
  return output;
}
