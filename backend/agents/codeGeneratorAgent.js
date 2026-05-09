import { buildReactNativeFiles } from '../tools/templateRenderer.js';

export async function runCodeGeneratorAgent({ analysis, structure, ui, conversionProfile, builderConfig, memory, publicBaseUrl, appProfile }) {
  const output = buildReactNativeFiles({ analysis, structure, ui, conversionProfile, builderConfig, publicBaseUrl, appProfile });
  output.template = {
    mode: 'json-injection',
    root: 'app-template',
    stateBindings: ['products', 'cart', 'selectedProduct'],
    screens: ['HomeScreen', 'DetailScreen', 'CartScreen'],
    navigation: {
      stack: ['Main', 'Detail', 'FallbackBrowser'],
      tabs: ['Home', 'Cart']
    }
  };
  await memory?.saveContext?.({ input: 'Generate React Native code' }, { output: JSON.stringify(output) });
  return output;
}
