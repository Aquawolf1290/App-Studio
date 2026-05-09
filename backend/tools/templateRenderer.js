import { buildPlatformAdapter } from '../services/platformAdapterService.js';

export function buildReactNativeFiles({ analysis, structure, ui, conversionProfile, builderConfig, publicBaseUrl, appProfile }) {
  const slug = appProfile?.slug || slugify(`${safeHostname(analysis.url)}-${structure.appName}`);
  const scheme = slug.replace(/-/g, '');
  const androidPackage = appProfile?.androidPackage || buildAndroidPackage(analysis.url, slug);
  const platformAdapter = buildPlatformAdapter({ analysis, structure, ui });
  const generatedConfig = {
    sourceUrl: analysis.url,
    appName: structure.appName,
    slug,
    scheme,
    androidPackage,
    versionCode: appProfile?.versionCode || 1,
    versionName: appProfile?.versionName || '1.0.0',
    releaseName: appProfile?.releaseName || `${structure.appName} 1.0.0`,
    branding: {
      siteName: analysis.branding?.siteName || structure.appName,
      logoUrl: analysis.branding?.logoUrl || null,
      iconUrl: analysis.branding?.iconUrl || null,
      themeColor: analysis.branding?.themeColor || structure.theme.primary
    },
    expoOwner: process.env.EXPO_OWNER || null,
    easProjectId: null,
    metaDescription: analysis.metaDescription,
    theme: structure.theme,
    builder: normalizeBuilderConfig(builderConfig),
    warnings: analysis.scrapeWarnings,
    conversionProfile,
    platformApiUrl: publicBaseUrl || process.env.PUBLIC_MOBILE_API_URL || process.env.PUBLIC_BASE_URL || null,
    nativeApp: {
      category: structure.appType,
      navigation: structure.navigation,
      screens: ui.screens,
      reusableComponents: ui.reusableComponents,
      unsupportedPages: ui.unsupportedPages,
      dataStrategy: structure.dataStrategy,
      nativeFeatures: structure.nativeFeatures,
      fallback: structure.fallback,
      platformAdapter,
      recommendations: conversionProfile.recommendedEnhancements
    }
  };

  return {
    files: [
      { path: 'package.json', content: expoPackageJson(slug) },
      { path: 'babel.config.js', content: "module.exports = function(api) { api.cache(true); return { presets: ['babel-preset-expo'] }; };\n" },
      { path: 'app.config.js', content: expoAppConfig() },
      { path: 'eas.json', content: easJson() },
      { path: 'App.js', content: expoAppJs() },
      { path: 'src/config/generated.json', content: `${JSON.stringify(generatedConfig, null, 2)}\n` },
      { path: 'src/navigation/RootNavigator.js', content: expoRootNavigator() },
      { path: 'src/navigation/TabNavigator.js', content: expoTabNavigator() },
      { path: 'src/store/useStore.js', content: expoUseStore() },
      { path: 'src/utils/catalog.js', content: expoCatalogUtils() },
      { path: 'src/utils/imageResolver.js', content: expoImageResolver() },
      { path: 'src/components/ProductCard.js', content: expoProductCard() },
      { path: 'src/screens/HomeScreen.js', content: expoHomeScreen() },
      { path: 'src/screens/DetailScreen.js', content: expoDetailScreen() },
      { path: 'src/screens/CartScreen.js', content: expoCartScreen() },
      { path: 'src/screens/FallbackBrowserScreen.js', content: expoFallbackBrowserScreen() },
      { path: 'src/hooks/useCachedPayload.js', content: expoUseCachedPayload() },
      { path: 'src/services/apiClient.js', content: expoApiClient() },
      { path: 'src/services/cacheStore.js', content: expoCacheStore() },
      { path: 'src/services/deviceFeatures.js', content: expoDeviceFeatures() },
      { path: 'src/services/notifications.js', content: expoNotifications() },
      { path: '.gitignore', content: "node_modules\n.expo\n.env\n" },
      { path: 'README.md', content: generatedMobileReadme(structure.appName) }
    ]
  };
}

function normalizeBuilderConfig(builderConfig = {}) {
  return {
    shell: {
      mode: builderConfig.shell?.mode || 'hybrid',
      header: builderConfig.shell?.header || 'branded',
      bottomNav: builderConfig.shell?.bottomNav ?? true,
      launchScreen: builderConfig.shell?.launchScreen || 'native-home'
    },
    navigation: Array.isArray(builderConfig.navigation) ? builderConfig.navigation : [],
    plugins: builderConfig.plugins || {}
  };
}

export function buildPwaFiles({ analysis, structure }) {
  const appName = structure.appName;
  return {
    files: [
      {
        path: 'manifest.json',
        content: JSON.stringify({
          name: appName,
          short_name: appName.slice(0, 12),
          start_url: '/',
          display: 'standalone',
          background_color: structure.theme.background,
          theme_color: structure.theme.primary,
          description: analysis.metaDescription,
          icons: [
            { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' }
          ]
        }, null, 2)
      },
      { path: 'service-worker.js', content: pwaServiceWorker() },
      { path: 'offline.html', content: pwaOfflineHtml(appName, structure.theme) },
      { path: 'README.md', content: pwaReadme(appName) }
    ]
  };
}

function expoPackageJson(slug) {
  return JSON.stringify({
    name: slug,
    version: '1.0.0',
    private: true,
    main: 'node_modules/expo/AppEntry.js',
    scripts: {
      start: 'expo start',
      android: 'expo run:android',
      web: 'expo start --web',
      'build:apk': 'eas build --platform android --profile preview',
      'build:aab': 'eas build --platform android --profile production'
    },
    dependencies: {
      '@react-native-async-storage/async-storage': '^2.1.0',
      '@react-navigation/bottom-tabs': '^7.4.2',
      '@react-navigation/native': '^7.1.9',
      '@react-navigation/native-stack': '^7.3.14',
      'expo': '^54.0.0',
      'expo-constants': '^18.0.0',
      'expo-device': '^8.0.0',
      'expo-document-picker': '^13.0.3',
      'expo-image-picker': '^17.0.8',
      'expo-notifications': '^0.32.0',
      'expo-status-bar': '^3.0.0',
      'react': '19.1.0',
      'react-native': '0.81.0',
      'react-native-safe-area-context': '^5.6.0',
      'react-native-screens': '^4.16.0',
      'react-native-webview': '^13.16.0',
      'zustand': '^5.0.8'
    },
    devDependencies: {
      'babel-preset-expo': '^54.0.0'
    }
  }, null, 2);
}

function expoAppConfig() {
  return `const fs = require('node:fs');
const path = require('node:path');
const generated = require('./src/config/generated.json');

module.exports = () => {
  const projectId = process.env.EXPO_PROJECT_ID || generated.easProjectId;
  const owner = process.env.EXPO_OWNER || generated.expoOwner;
  const googleServicesFile = path.join(__dirname, 'google-services.json');
  const plugins = [];

  try {
    require.resolve('expo-notifications/package.json');
    plugins.push('expo-notifications');
  } catch {}

  return {
    expo: {
      name: generated.appName,
      slug: generated.slug,
      scheme: generated.scheme,
      version: generated.versionName,
      icon: './assets/icon.png',
      orientation: 'portrait',
      userInterfaceStyle: 'light',
      owner,
      splash: {
        image: './assets/splash-icon.png',
        resizeMode: 'contain',
        backgroundColor: generated.theme.background
      },
      android: {
        package: generated.androidPackage,
        versionCode: generated.versionCode,
        permissions: ['INTERNET', 'POST_NOTIFICATIONS', 'CAMERA', 'READ_EXTERNAL_STORAGE'],
        adaptiveIcon: {
          foregroundImage: './assets/adaptive-foreground.png',
          backgroundColor: generated.theme.background
        },
        googleServicesFile: fs.existsSync(googleServicesFile) ? './google-services.json' : undefined
      },
      plugins,
      extra: {
        sourceUrl: generated.sourceUrl,
        platformApiUrl: process.env.EXPO_PUBLIC_PLATFORM_API_URL || generated.platformApiUrl,
        eas: projectId ? { projectId } : undefined
      }
    }
  };
};
`;
}

function easJson() {
  return `${JSON.stringify({
    cli: {
      version: '>= 18.5.0',
      appVersionSource: 'local'
    },
    build: {
      preview: {
        distribution: 'internal',
        android: { buildType: 'apk' }
      },
      production: {
        android: { buildType: 'app-bundle' }
      }
    }
  }, null, 2)}\n`;
}

function expoAppJs() {
  return `import React from 'react';
import { NavigationContainer, DefaultTheme } from '@react-navigation/native';
import { StatusBar } from 'expo-status-bar';
import RootNavigator from './src/navigation/RootNavigator';
import generated from './src/config/generated.json';
import { configureNotifications } from './src/services/notifications';

configureNotifications().catch(() => {});

const theme = {
  ...DefaultTheme,
  colors: {
    ...DefaultTheme.colors,
    background: generated.theme.background,
    text: generated.theme.text,
    primary: generated.theme.primary,
    card: '#ffffff',
    border: '#dbe4ee'
  }
};

export default function App() {
  return (
    <NavigationContainer theme={theme}>
      <StatusBar style="dark" />
      <RootNavigator />
    </NavigationContainer>
  );
}
`;
}

function expoRootNavigator() {
  return `import React from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import generated from '../config/generated.json';
import TabNavigator from './TabNavigator';
import DetailScreen from '../screens/DetailScreen';
import FallbackBrowserScreen from '../screens/FallbackBrowserScreen';

const Stack = createNativeStackNavigator();

export default function RootNavigator() {
  return (
    <Stack.Navigator>
      <Stack.Screen name="Main" component={TabNavigator} options={{ headerShown: false }} />
      <Stack.Screen
        name="Detail"
        component={DetailScreen}
        options={({ route }) => ({
          title: route.params?.item?.title || 'Product',
          headerShadowVisible: false,
          headerStyle: { backgroundColor: '#ffffff' },
          headerTintColor: generated.theme.text
        })}
      />
      <Stack.Screen
        name="FallbackBrowser"
        component={FallbackBrowserScreen}
        options={({ route }) => ({
          title: route.params?.title || 'Fallback page',
          headerShadowVisible: false,
          headerStyle: { backgroundColor: '#ffffff' },
          headerTintColor: generated.theme.text
        })}
      />
    </Stack.Navigator>
  );
}
`;
}

function expoTabNavigator() {
  return `import React from 'react';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import generated from '../config/generated.json';
import HomeScreen from '../screens/HomeScreen';
import CartScreen from '../screens/CartScreen';

const Tab = createBottomTabNavigator();

export default function TabNavigator() {
  return (
    <Tab.Navigator
      screenOptions={{
        headerShown: true,
        tabBarActiveTintColor: generated.theme.primary,
        tabBarInactiveTintColor: '#64748b',
        tabBarStyle: { height: 62, paddingBottom: 8, paddingTop: 8 },
        headerShadowVisible: false,
        headerStyle: { backgroundColor: '#ffffff' },
        headerTitleStyle: { color: generated.theme.text, fontWeight: '800' }
      }}
    >
      <Tab.Screen name="Home" component={HomeScreen} options={{ title: 'Home' }} />
      <Tab.Screen name="Cart" component={CartScreen} options={{ title: 'Cart' }} />
    </Tab.Navigator>
  );
}
`;
}

function expoCatalogUtils() {
  return `import generated from '../config/generated.json';

export function findScreenByKinds(kinds = []) {
  const wanted = new Set(kinds.map((entry) => String(entry || '').toLowerCase()));
  return generated.nativeApp.screens.find((screen) => wanted.has(String(screen.kind || '').toLowerCase()))
    || generated.nativeApp.screens.find((screen) => wanted.has(String(screen.route || '').toLowerCase()))
    || generated.nativeApp.screens[0]
    || null;
}

export function buildSeedProducts() {
  const adapterProducts = (generated.nativeApp.platformAdapter?.entrypoints?.featuredProducts || []).map((item, index) => normalizeProduct(item, index));
  const screenProducts = generated.nativeApp.screens
    .flatMap((screen) => (screen.components || []).flatMap((component) => component.items || []))
    .map((item, index) => normalizeProduct(item, index));
  const unique = dedupeProducts(adapterProducts.concat(screenProducts)).filter((item) => item.title);
  return unique.length ? unique : defaultProducts();
}

export function dedupeProducts(items = []) {
  const seen = new Set();
  return items.filter((item, index) => {
    const normalized = normalizeProduct(item, index);
    const key = normalized.id;
    if (seen.has(key)) return false;
    seen.add(key);
    Object.assign(item, normalized);
    return true;
  }).map((item, index) => normalizeProduct(item, index));
}

export function mergeProducts(current = [], incoming = []) {
  return dedupeProducts([...(incoming || []), ...(current || [])]);
}

export function normalizeProduct(entry, index = 0) {
  const title = String(entry?.title || entry?.name || 'Item ' + (index + 1)).trim();
  const href = entry?.href || entry?.url || null;
  const price = entry?.price || parsePrice(entry?.subtitle || entry?.badge || '');
  return {
    id: String(entry?.id || entry?.handle || slugify(title + '-' + index)),
    title,
    subtitle: entry?.subtitle ? String(entry.subtitle) : price ? formatCurrency(price) : null,
    description: String(entry?.description || '').trim() || null,
    image: entry?.image || entry?.imageUrl || entry?.thumbnail || null,
    href,
    price: price || null,
    kind: entry?.kind || inferKind(href, title),
    actions: Array.isArray(entry?.actions) && entry.actions.length ? entry.actions : ['view_details', 'add_to_cart']
  };
}

export function buildFallbackItems() {
  return buildSeedProducts().slice(0, 8);
}

export function formatCurrency(value) {
  if (typeof value === 'string' && value.trim() && /[$€£₹]/.test(value)) return value.trim();
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return null;
  return '$' + numeric.toFixed(2);
}

function parsePrice(value) {
  const match = String(value || '').match(/([0-9]+(?:[.,][0-9]{1,2})?)/);
  if (!match) return null;
  const numeric = Number(match[1].replace(/,/g, ''));
  return Number.isFinite(numeric) ? numeric : null;
}

function inferKind(href, title) {
  if (/product/i.test(String(href || ''))) return 'product';
  if (/collection|category|catalog|shop/i.test(String(href || '') + ' ' + String(title || ''))) return 'category';
  return 'product';
}

function defaultProducts() {
  return [
    { id: 'starter-1', title: 'Featured item', subtitle: '$24.00', price: 24, description: 'Generated starter content keeps the app interactive even when the source site could not be mapped deeply.', image: null, href: null, kind: 'product', actions: ['view_details', 'add_to_cart'] },
    { id: 'starter-2', title: 'Popular pick', subtitle: '$38.00', price: 38, description: 'Use this default catalog to validate navigation, state, and cart behavior in the exported app.', image: null, href: null, kind: 'product', actions: ['view_details', 'add_to_cart'] },
    { id: 'starter-3', title: 'New arrival', subtitle: '$42.00', price: 42, description: 'Replace this with live data as soon as the parser or adapter extracts richer payloads.', image: null, href: null, kind: 'product', actions: ['view_details', 'add_to_cart'] }
  ];
}

function slugify(value) {
  return String(value || 'item')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64) || 'item';
}
`;
}

function expoUseStore() {
  return `import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { buildSeedProducts, dedupeProducts, mergeProducts, normalizeProduct } from '../utils/catalog';

const initialProducts = buildSeedProducts();

const useStore = create(
  persist(
    (set, get) => ({
      cart: [],
      selectedProduct: null,
      products: initialProducts,
      saved: [],
      user: {},
      setProducts(items = []) {
        const next = mergeProducts(get().products, items.map((item, index) => normalizeProduct(item, index)));
        set({ products: next });
      },
      selectProduct(product) {
        if (!product) return;
        const normalized = normalizeProduct(product);
        set({ selectedProduct: normalized, products: mergeProducts(get().products, [normalized]) });
      },
      addToCart(product) {
        if (!product) return;
        const normalized = normalizeProduct(product);
        const existing = get().cart.find((entry) => entry.id === normalized.id);
        const nextCart = existing
          ? get().cart.map((entry) => entry.id === normalized.id ? { ...entry, quantity: entry.quantity + 1 } : entry)
          : [...get().cart, { ...normalized, quantity: 1 }];
        set({
          cart: nextCart,
          selectedProduct: normalized,
          products: mergeProducts(get().products, [normalized])
        });
      },
      removeFromCart(productId) {
        set({ cart: get().cart.filter((entry) => entry.id !== productId) });
      },
      changeQuantity(productId, delta) {
        const nextCart = get().cart
          .map((entry) => entry.id === productId ? { ...entry, quantity: Math.max(0, entry.quantity + delta) } : entry)
          .filter((entry) => entry.quantity > 0);
        set({ cart: nextCart });
      },
      toggleSaved(product) {
        if (!product) return;
        const normalized = normalizeProduct(product);
        const exists = get().saved.some((entry) => entry.id === normalized.id);
        set({
          saved: exists
            ? get().saved.filter((entry) => entry.id !== normalized.id)
            : dedupeProducts([...get().saved, normalized]),
          products: mergeProducts(get().products, [normalized])
        });
      },
      clearCart() {
        set({ cart: [] });
      }
    }),
    {
      name: 'generated-native-app-store',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (state) => ({
        cart: state.cart,
        selectedProduct: state.selectedProduct,
        products: state.products,
        saved: state.saved,
        user: state.user
      })
    }
  )
);

export default useStore;
`;
}

function expoImageResolver() {
  return `const PLACEHOLDER = 'https://via.placeholder.com/800x800.png?text=App';

export function resolveImageUrl(input, baseUrl) {
  if (!input) return PLACEHOLDER;

  const direct = firstCandidate(input);
  if (!direct) return PLACEHOLDER;

  try {
    if (/^data:image\\//i.test(direct)) return direct;
    return new URL(direct, baseUrl).toString();
  } catch {
    return PLACEHOLDER;
  }
}

export function extractImageCandidate(entry = {}) {
  return firstCandidate(
    entry.image ||
    entry.imageUrl ||
    entry.thumbnail ||
    entry.src ||
    entry['data-src'] ||
    entry.dataset?.src ||
    pickFromSrcSet(entry.srcset || entry['data-srcset'] || entry.dataset?.srcset)
  );
}

function pickFromSrcSet(value) {
  const first = String(value || '')
    .split(',')
    .map((part) => part.trim().split(/\\s+/)[0])
    .find(Boolean);
  return first || null;
}

function firstCandidate(value) {
  if (!value) return null;
  if (typeof value === 'string') return value.trim() || null;
  if (Array.isArray(value)) return value.map(firstCandidate).find(Boolean) || null;
  if (typeof value === 'object') {
    return firstCandidate(
      value.url ||
      value.src ||
      value['data-src'] ||
      value.image ||
      pickFromSrcSet(value.srcset || value['data-srcset'])
    );
  }
  return null;
}
`;
}

function expoProductCard() {
  return `import React from 'react';
import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import generated from '../config/generated.json';
import { extractImageCandidate, resolveImageUrl } from '../utils/imageResolver';

export default function ProductCard({ product, onPress, onAddToCart, onToggleSaved, saved }) {
  const imageUri = resolveImageUrl(extractImageCandidate(product), generated.sourceUrl);
  return (
    <View style={styles.card}>
      <TouchableOpacity activeOpacity={0.9} style={styles.pressArea} onPress={onPress}>
        <Image source={{ uri: imageUri }} style={styles.image} />
        <View style={styles.copy}>
          <Text style={styles.title} numberOfLines={2}>{product.title}</Text>
          {product.subtitle ? <Text style={styles.price}>{product.subtitle}</Text> : null}
        </View>
      </TouchableOpacity>
      <View style={styles.actions}>
        <TouchableOpacity activeOpacity={0.85} style={styles.secondaryButton} onPress={onToggleSaved}>
          <Text style={styles.secondaryButtonText}>{saved ? 'Saved' : 'Save'}</Text>
        </TouchableOpacity>
        <TouchableOpacity activeOpacity={0.85} style={[styles.primaryButton, { backgroundColor: generated.theme.primary }]} onPress={onAddToCart}>
          <Text style={styles.primaryButtonText}>Add</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flex: 1,
    borderRadius: 20,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    overflow: 'hidden'
  },
  pressArea: { flex: 1 },
  image: { width: '100%', height: 158, backgroundColor: '#eef2f7' },
  copy: { padding: 12, gap: 4, minHeight: 78 },
  title: { color: generated.theme.text, fontWeight: '800' },
  price: { color: generated.theme.primary, fontWeight: '800' },
  actions: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 12,
    paddingBottom: 12
  },
  primaryButton: {
    flex: 1,
    minHeight: 40,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center'
  },
  primaryButtonText: { color: '#ffffff', fontWeight: '900' },
  secondaryButton: {
    minWidth: 78,
    minHeight: 40,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#dbe4ee',
    backgroundColor: '#f8fafc'
  },
  secondaryButtonText: { color: generated.theme.text, fontWeight: '800' }
});
`;
}

function expoHomeScreen() {
  return `import React, { useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import generated from '../config/generated.json';
import ProductCard from '../components/ProductCard';
import { useCachedPayload } from '../hooks/useCachedPayload';
import useStore from '../store/useStore';
import { buildFallbackItems, findScreenByKinds, normalizeProduct } from '../utils/catalog';

const homeScreen = findScreenByKinds(['home', 'dashboard', 'content']);

export default function HomeScreen({ navigation }) {
  const [refreshNonce, setRefreshNonce] = useState(0);
  const { payload, loading, error, refresh } = useCachedPayload({
    screen: homeScreen,
    baseUrl: generated.sourceUrl,
    platformAdapter: generated.nativeApp.platformAdapter,
    refreshNonce
  });
  const products = useStore((state) => state.products);
  const cart = useStore((state) => state.cart);
  const saved = useStore((state) => state.saved);
  const setProducts = useStore((state) => state.setProducts);
  const selectProduct = useStore((state) => state.selectProduct);
  const addToCart = useStore((state) => state.addToCart);
  const toggleSaved = useStore((state) => state.toggleSaved);

  useEffect(() => {
    if (payload?.items?.length) setProducts(payload.items);
  }, [payload?.items, setProducts]);

  const featured = useMemo(() => {
    const source = products.length ? products : buildFallbackItems();
    return source.slice(0, 6).map((item, index) => normalizeProduct(item, index));
  }, [products]);

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={loading}
            onRefresh={() => {
              setRefreshNonce((value) => value + 1);
              refresh();
            }}
            tintColor={generated.theme.primary}
          />
        }
      >
        <View style={styles.hero}>
          <Text style={styles.kicker}>{generated.nativeApp.category.toUpperCase()}</Text>
          <Text style={styles.title}>{generated.appName}</Text>
          <Text style={styles.summary}>{generated.metaDescription || homeScreen?.summary || 'A native app experience generated from your site structure and live content.'}</Text>
          <View style={styles.ctaRow}>
            <Pressable
              style={[styles.primaryButton, { backgroundColor: generated.theme.primary }]}
              onPress={() => {
                const firstProduct = featured[0];
                if (firstProduct) {
                  selectProduct(firstProduct);
                  navigation.navigate('Detail', { item: firstProduct });
                }
              }}
            >
              <Text style={styles.primaryButtonText}>Open app</Text>
            </Pressable>
            <Pressable style={styles.secondaryButton} onPress={() => navigation.navigate('Cart')}>
              <Text style={styles.secondaryButtonText}>Cart ({cart.reduce((count, item) => count + item.quantity, 0)})</Text>
            </Pressable>
          </View>
        </View>

        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Featured products</Text>
        </View>

        <FlatList
          horizontal
          data={featured}
          keyExtractor={(item) => item.id}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.rail}
          renderItem={({ item }) => {
            const isSaved = saved.some((entry) => entry.id === item.id);
            return (
              <View style={styles.railCard}>
                <ProductCard
                  product={item}
                  saved={isSaved}
                  onPress={() => {
                    selectProduct(item);
                    navigation.navigate('Detail', { item });
                  }}
                  onAddToCart={() => addToCart(item)}
                  onToggleSaved={() => toggleSaved(item)}
                />
              </View>
            );
          }}
        />

        {generated.nativeApp.recommendations?.length ? (
          <View style={styles.insightPanel}>
            <Text style={styles.insightTitle}>Smart suggestions</Text>
            {generated.nativeApp.recommendations.slice(0, 3).map((item) => (
              <Text key={item} style={styles.insightItem}>{item}</Text>
            ))}
          </View>
        ) : null}

        {error ? <Text style={styles.errorText}>{error}</Text> : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: generated.theme.background },
  content: { padding: 18, gap: 18, paddingBottom: 36 },
  hero: {
    padding: 20,
    borderRadius: 24,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    gap: 10
  },
  kicker: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: '#eef2ff',
    color: generated.theme.primary,
    fontSize: 11,
    fontWeight: '800'
  },
  title: { color: generated.theme.text, fontSize: 30, fontWeight: '900' },
  summary: { color: '#526070', lineHeight: 22 },
  ctaRow: { flexDirection: 'row', gap: 10, marginTop: 4 },
  primaryButton: { flex: 1, minHeight: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  primaryButtonText: { color: '#ffffff', fontWeight: '900' },
  secondaryButton: { minWidth: 104, minHeight: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#dbe4ee', backgroundColor: '#f8fafc', paddingHorizontal: 14 },
  secondaryButtonText: { color: generated.theme.text, fontWeight: '800' },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionTitle: { color: generated.theme.text, fontSize: 20, fontWeight: '900' },
  sectionLink: { color: generated.theme.primary, fontWeight: '800' },
  rail: { gap: 12 },
  railCard: { width: 228 },
  insightPanel: { padding: 18, borderRadius: 22, backgroundColor: '#ffffff', borderWidth: 1, borderColor: '#e2e8f0', gap: 8 },
  insightTitle: { color: generated.theme.text, fontWeight: '900', fontSize: 16 },
  insightItem: { color: '#526070', lineHeight: 20 },
  errorText: { color: '#b91c1c', lineHeight: 20 }
});
`;
}

function expoProductListScreen() {
  return `import React, { useEffect, useMemo, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import generated from '../config/generated.json';
import ProductCard from '../components/ProductCard';
import { useCachedPayload } from '../hooks/useCachedPayload';
import useAppStore from '../store/useAppStore';
import { buildFallbackItems, findScreenByKinds, normalizeProduct } from '../utils/catalog';

const shopScreen = findScreenByKinds(['catalog', 'feed', 'content']);

export default function ProductListScreen({ navigation }) {
  const [query, setQuery] = useState('');
  const [refreshNonce, setRefreshNonce] = useState(0);
  const { payload, loading, error, refresh } = useCachedPayload({
    screen: shopScreen,
    baseUrl: generated.sourceUrl,
    platformAdapter: generated.nativeApp.platformAdapter,
    refreshNonce
  });
  const products = useAppStore((state) => state.products);
  const saved = useAppStore((state) => state.saved);
  const setProducts = useAppStore((state) => state.setProducts);
  const selectProduct = useAppStore((state) => state.selectProduct);
  const addToCart = useAppStore((state) => state.addToCart);
  const toggleSaved = useAppStore((state) => state.toggleSaved);

  useEffect(() => {
    if (payload?.items?.length) setProducts(payload.items);
  }, [payload?.items, setProducts]);

  const dataset = useMemo(() => {
    const source = products.length ? products : buildFallbackItems();
    const normalized = source.map((item, index) => normalizeProduct(item, index));
    if (!query.trim()) return normalized;
    const lowered = query.trim().toLowerCase();
    return normalized.filter((item) => [item.title, item.subtitle, item.description].join(' ').toLowerCase().includes(lowered));
  }, [products, query]);

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>{shopScreen?.title || 'Shop'}</Text>
        <Text style={styles.summary}>{shopScreen?.summary || 'Browse live catalog content in a native list with cart state and detail routes.'}</Text>
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search products"
          placeholderTextColor="#94a3b8"
          style={styles.searchInput}
        />
      </View>

      <FlatList
        data={dataset}
        numColumns={2}
        key={'grid-2'}
        keyExtractor={(item) => item.id}
        columnWrapperStyle={styles.gridRow}
        contentContainerStyle={styles.list}
        refreshControl={
          <RefreshControl
            refreshing={loading}
            onRefresh={() => {
              setRefreshNonce((value) => value + 1);
              refresh();
            }}
            tintColor={generated.theme.primary}
          />
        }
        renderItem={({ item }) => {
          const isSaved = saved.some((entry) => entry.id === item.id);
          return (
            <View style={styles.gridItem}>
              <ProductCard
                product={item}
                saved={isSaved}
                onPress={() => {
                  selectProduct(item);
                  navigation.navigate('ProductDetail', { item });
                }}
                onAddToCart={() => addToCart(item)}
                onToggleSaved={() => toggleSaved(item)}
              />
            </View>
          );
        }}
        ListEmptyComponent={<Text style={styles.emptyText}>{error || 'No matching products yet. Try another query or pull to refresh.'}</Text>}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: generated.theme.background },
  header: { paddingHorizontal: 18, paddingTop: 18, paddingBottom: 12, gap: 8 },
  title: { color: generated.theme.text, fontSize: 28, fontWeight: '900' },
  summary: { color: '#526070', lineHeight: 22 },
  searchInput: {
    minHeight: 48,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#dbe4ee',
    backgroundColor: '#ffffff',
    paddingHorizontal: 14,
    color: generated.theme.text
  },
  list: { paddingHorizontal: 18, paddingBottom: 32, gap: 12 },
  gridRow: { gap: 12 },
  gridItem: { flex: 1 },
  emptyText: { color: '#64748b', textAlign: 'center', paddingVertical: 24, lineHeight: 22 }
});
`;
}

function expoSavedScreen() {
  return `import React from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import generated from '../config/generated.json';
import ProductCard from '../components/ProductCard';
import useAppStore from '../store/useAppStore';

export default function SavedScreen({ navigation }) {
  const saved = useAppStore((state) => state.saved);
  const selectProduct = useAppStore((state) => state.selectProduct);
  const addToCart = useAppStore((state) => state.addToCart);
  const toggleSaved = useAppStore((state) => state.toggleSaved);

  return (
    <SafeAreaView style={styles.container}>
      <FlatList
        data={saved}
        numColumns={2}
        key={'saved-2'}
        keyExtractor={(item) => item.id}
        columnWrapperStyle={styles.gridRow}
        contentContainerStyle={styles.list}
        renderItem={({ item }) => (
          <View style={styles.gridItem}>
            <ProductCard
              product={item}
              saved
              onPress={() => {
                selectProduct(item);
                navigation.navigate('ProductDetail', { item });
              }}
              onAddToCart={() => addToCart(item)}
              onToggleSaved={() => toggleSaved(item)}
            />
          </View>
        )}
        ListHeaderComponent={<Text style={styles.title}>Saved items</Text>}
        ListEmptyComponent={
          <View style={styles.emptyWrap}>
            <Text style={styles.emptyTitle}>No saved items yet</Text>
            <Text style={styles.emptyText}>Tap Save on a product card and it will appear here.</Text>
          </View>
        }
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: generated.theme.background },
  list: { padding: 18, gap: 12, paddingBottom: 32 },
  title: { color: generated.theme.text, fontSize: 28, fontWeight: '900', marginBottom: 6 },
  gridRow: { gap: 12 },
  gridItem: { flex: 1 },
  emptyWrap: { paddingVertical: 32, gap: 8 },
  emptyTitle: { color: generated.theme.text, fontSize: 18, fontWeight: '800' },
  emptyText: { color: '#64748b', lineHeight: 22 }
});
`;
}

function expoCartScreen() {
  return `import React, { useMemo } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import generated from '../config/generated.json';
import useStore from '../store/useStore';

export default function CartScreen({ navigation }) {
  const cart = useStore((state) => state.cart);
  const products = useStore((state) => state.products);
  const selectProduct = useStore((state) => state.selectProduct);
  const changeQuantity = useStore((state) => state.changeQuantity);
  const removeFromCart = useStore((state) => state.removeFromCart);
  const clearCart = useStore((state) => state.clearCart);
  const total = useMemo(
    () => cart.reduce((sum, item) => sum + (Number(item.price) || 0) * item.quantity, 0),
    [cart]
  );
  const checkoutUrl = generated.nativeApp.platformAdapter?.routeMap?.checkout || generated.sourceUrl;

  return (
    <SafeAreaView style={styles.container}>
      <FlatList
        data={cart}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        renderItem={({ item }) => (
          <View style={styles.row}>
            <View style={styles.copy}>
              <Text style={styles.title}>{item.title}</Text>
              {item.subtitle ? <Text style={styles.meta}>{item.subtitle}</Text> : null}
            </View>
            <View style={styles.controls}>
              <Pressable style={styles.qtyButton} onPress={() => changeQuantity(item.id, -1)}><Text style={styles.qtyText}>-</Text></Pressable>
              <Text style={styles.qtyValue}>{item.quantity}</Text>
              <Pressable style={styles.qtyButton} onPress={() => changeQuantity(item.id, 1)}><Text style={styles.qtyText}>+</Text></Pressable>
            </View>
            <Pressable onPress={() => removeFromCart(item.id)}>
              <Text style={styles.removeText}>Remove</Text>
            </Pressable>
          </View>
        )}
        ListHeaderComponent={<Text style={styles.headerTitle}>Cart</Text>}
        ListFooterComponent={cart.length ? (
          <View style={styles.footer}>
            <Text style={styles.totalLabel}>Estimated total</Text>
            <Text style={styles.totalValue}>{'$' + total.toFixed(2)}</Text>
            <View style={styles.actionRow}>
              <Pressable style={[styles.primaryButton, { backgroundColor: generated.theme.primary }]} onPress={() => navigation.navigate('FallbackBrowser', { url: checkoutUrl, title: 'Checkout' })}>
                <Text style={styles.primaryButtonText}>Checkout</Text>
              </Pressable>
              <Pressable style={styles.secondaryButton} onPress={() => clearCart()}>
                <Text style={styles.secondaryButtonText}>Clear</Text>
              </Pressable>
            </View>
          </View>
        ) : null}
        ListEmptyComponent={
          <View style={styles.emptyWrap}>
            <Text style={styles.emptyTitle}>Your cart is empty</Text>
            <Text style={styles.emptyText}>Add products from the Shop tab and they will appear here with live quantity controls.</Text>
            <Pressable style={[styles.primaryButton, { backgroundColor: generated.theme.primary }]} onPress={() => {
              const firstProduct = products[0];
              if (firstProduct) {
                selectProduct(firstProduct);
                navigation.navigate('Detail', { item: firstProduct });
              } else {
                navigation.navigate('Home');
              }
            }}>
              <Text style={styles.primaryButtonText}>Browse products</Text>
            </Pressable>
          </View>
        }
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: generated.theme.background },
  list: { padding: 18, gap: 12, paddingBottom: 32, flexGrow: 1 },
  headerTitle: { color: generated.theme.text, fontSize: 28, fontWeight: '900', marginBottom: 6 },
  row: {
    borderRadius: 20,
    padding: 16,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    gap: 12
  },
  copy: { gap: 4 },
  title: { color: generated.theme.text, fontWeight: '800' },
  meta: { color: generated.theme.primary, fontWeight: '700' },
  controls: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  qtyButton: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: '#f8fafc', borderWidth: 1, borderColor: '#dbe4ee' },
  qtyText: { color: generated.theme.text, fontWeight: '900', fontSize: 16 },
  qtyValue: { color: generated.theme.text, fontWeight: '800', minWidth: 20, textAlign: 'center' },
  removeText: { color: '#b91c1c', fontWeight: '700' },
  footer: { marginTop: 12, borderRadius: 22, padding: 18, backgroundColor: '#ffffff', borderWidth: 1, borderColor: '#e2e8f0', gap: 10 },
  totalLabel: { color: '#526070', fontWeight: '700' },
  totalValue: { color: generated.theme.text, fontSize: 30, fontWeight: '900' },
  actionRow: { flexDirection: 'row', gap: 10 },
  primaryButton: { flex: 1, minHeight: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  primaryButtonText: { color: '#ffffff', fontWeight: '900' },
  secondaryButton: { minWidth: 88, minHeight: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#dbe4ee', backgroundColor: '#f8fafc', paddingHorizontal: 16 },
  secondaryButtonText: { color: generated.theme.text, fontWeight: '800' },
  emptyWrap: { flex: 1, justifyContent: 'center', gap: 10, paddingBottom: 48 },
  emptyTitle: { color: generated.theme.text, fontSize: 20, fontWeight: '900' },
  emptyText: { color: '#64748b', lineHeight: 22 }
});
`;
}

function expoGeneratedScreen() {
  return `import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import generated from '../config/generated.json';
import NativeRenderer from '../components/NativeRenderer';
import { useCachedPayload } from '../hooks/useCachedPayload';
import useAppStore from '../store/useAppStore';
import { buildFallbackItems } from '../utils/catalog';

export default function GeneratedScreen({ navigation, route, screenId }) {
  const screen = useMemo(
    () => generated.nativeApp.screens.find((entry) => entry.id === (screenId || route.params?.screenId)) || generated.nativeApp.screens[0],
    [screenId, route.params?.screenId]
  );
  const [refreshNonce, setRefreshNonce] = useState(0);
  const setProducts = useAppStore((state) => state.setProducts);
  const { payload, loading, error, refresh } = useCachedPayload({
    screen,
    baseUrl: generated.sourceUrl,
    platformAdapter: generated.nativeApp.platformAdapter,
    refreshNonce
  });

  useEffect(() => {
    if (payload?.items?.length) setProducts(payload.items);
  }, [payload?.items, setProducts]);

  if (!screen) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.emptyState}>
          <Text style={styles.emptyTitle}>No screen mapped</Text>
          <Text style={styles.emptyText}>The website parser did not produce a native screen yet.</Text>
        </View>
      </SafeAreaView>
    );
  }

  const screenPayload = payload && Array.isArray(payload.items) ? payload.items : buildFallbackItems();

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={loading}
            onRefresh={() => {
              setRefreshNonce((value) => value + 1);
              refresh();
            }}
            tintColor={generated.theme.primary}
          />
        }
      >
        <View style={styles.header}>
          <Text style={styles.kicker}>{generated.nativeApp.category.toUpperCase()}</Text>
          <Text style={styles.title}>{screen.title}</Text>
          <Text style={styles.summary}>{screen.summary}</Text>
        </View>

        {screen.supportLevel !== 'native' && (
          <Pressable
            style={styles.fallbackBanner}
            onPress={() => navigation.navigate('FallbackBrowser', { url: screen.dataSource.endpoint || generated.sourceUrl, title: screen.title })}
          >
            <Text style={styles.fallbackTitle}>Selective fallback enabled</Text>
            <Text style={styles.fallbackText}>This page has complex interactions, so the native app keeps a dedicated fallback route.</Text>
          </Pressable>
        )}

        <NativeRenderer
          components={screen.components}
          navigation={navigation}
          theme={generated.theme}
          payload={screenPayload}
          fallbackUrl={screen.dataSource.endpoint || generated.sourceUrl}
          screenTitle={screen.title}
        />

        {error && <Text style={styles.errorText}>{error}</Text>}

        {generated.nativeApp.recommendations?.length ? (
          <View style={styles.tipPanel}>
            <Text style={styles.tipTitle}>AI recommendations</Text>
            {generated.nativeApp.recommendations.slice(0, 3).map((item) => (
              <Text key={item} style={styles.tipItem}>{item}</Text>
            ))}
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: generated.theme.background },
  content: { padding: 18, gap: 16, paddingBottom: 32 },
  header: { gap: 8 },
  kicker: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: '#e2f7f2',
    color: generated.theme.primary,
    fontSize: 11,
    fontWeight: '800'
  },
  title: { color: generated.theme.text, fontSize: 28, fontWeight: '900' },
  summary: { color: '#526070', lineHeight: 22 },
  fallbackBanner: {
    borderRadius: 18,
    padding: 16,
    backgroundColor: '#fff7ed',
    borderWidth: 1,
    borderColor: '#fdba74',
    gap: 4
  },
  fallbackTitle: { color: '#9a3412', fontWeight: '800' },
  fallbackText: { color: '#9a3412', lineHeight: 20 },
  tipPanel: {
    borderRadius: 18,
    padding: 16,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    gap: 8
  },
  tipTitle: { color: generated.theme.text, fontWeight: '800', fontSize: 16 },
  tipItem: { color: '#526070', lineHeight: 20 },
  errorText: { color: '#b91c1c', lineHeight: 20 },
  emptyState: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 8 },
  emptyTitle: { color: generated.theme.text, fontSize: 24, fontWeight: '900' },
  emptyText: { color: '#64748b', textAlign: 'center', lineHeight: 22 }
});
`;
}

function expoConnectedStoreScreen() {
  return `import React, { useMemo, useState } from 'react';
import { Image, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import generated from '../config/generated.json';
import { useCachedPayload } from '../hooks/useCachedPayload';

const adapter = generated.nativeApp.platformAdapter;

export default function ConnectedStoreScreen({ navigation, route, screenId }) {
  const screen = useMemo(
    () => generated.nativeApp.screens.find((entry) => entry.id === screenId) || generated.nativeApp.screens[0],
    [screenId]
  );
  const [refreshNonce, setRefreshNonce] = useState(0);
  const payloadResponse = useCachedPayload({
    screen,
    baseUrl: generated.sourceUrl,
    platformAdapter: adapter,
    refreshNonce
  });

  if (!screen) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.emptyState}>
          <Text style={styles.emptyTitle}>No storefront mapped</Text>
          <Text style={styles.emptyText}>The adapter did not receive enough data to build a connected storefront.</Text>
        </View>
      </SafeAreaView>
    );
  }

  const routeName = String(route?.name || screen.route || '').toLowerCase();
  const entrypoints = adapter?.entrypoints || {};
  const featured = Array.isArray(payloadResponse.payload?.items) && payloadResponse.payload.items.length
    ? payloadResponse.payload.items
    : entrypoints.featuredProducts || [];
  const collections = entrypoints.collections || [];
  const quickLinks = entrypoints.quickLinks || [];
  const hero = entrypoints.hero || {};
  const isUtilityTab = /saved|cart|account|profile/i.test(routeName);
  const isBrowseTab = /shop|browse|discover/i.test(routeName);

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={payloadResponse.loading}
            onRefresh={() => {
              setRefreshNonce((value) => value + 1);
              payloadResponse.refresh();
            }}
            tintColor={generated.theme.primary}
          />
        }
      >
        <View style={styles.heroCard}>
          <View style={styles.heroCopy}>
            <Text style={styles.kicker}>{adapter?.displayName || 'Connected commerce'}</Text>
            <Text style={styles.title}>{hero.title || generated.appName}</Text>
            <Text style={styles.summary}>{hero.subtitle || screen.summary}</Text>
          </View>
          {hero.image ? <Image source={{ uri: hero.image }} style={styles.heroImage} /> : null}
        </View>

        <View style={styles.searchRow}>
          <TextInput
            placeholder={'Search ' + (adapter?.brandName || generated.appName)}
            placeholderTextColor="#94a3b8"
            style={styles.searchInput}
          />
          <Pressable style={[styles.searchButton, { backgroundColor: generated.theme.primary }]} onPress={() => openFallback(navigation, adapter?.routeMap?.search, 'Search')}>
            <Text style={styles.searchButtonText}>Search</Text>
          </Pressable>
        </View>

        {collections.length ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Collections</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View style={styles.chipRow}>
                {collections.slice(0, 8).map((item) => (
                  <Pressable key={item.title} style={styles.chip} onPress={() => openFallback(navigation, item.href || adapter?.routeMap?.shop, item.title)}>
                    <Text style={styles.chipTitle}>{item.title}</Text>
                    {item.subtitle ? <Text style={styles.chipMeta}>{item.subtitle}</Text> : null}
                  </Pressable>
                ))}
              </View>
            </ScrollView>
          </View>
        ) : null}

        {isUtilityTab ? (
          <View style={styles.utilityPanel}>
            <Text style={styles.sectionTitle}>{screen.title}</Text>
            <Text style={styles.utilityText}>
              {routeName.includes('cart')
                ? 'Cart and checkout stay connected to the live store session so customers can finish payment safely.'
                : 'Customer account actions stay connected to the live store session for authentication and order history.'}
            </Text>
            <Pressable style={[styles.primaryButton, { backgroundColor: generated.theme.primary }]} onPress={() => openFallback(navigation, routeName.includes('cart') ? adapter?.routeMap?.cart : adapter?.routeMap?.account, screen.title)}>
              <Text style={styles.primaryButtonText}>{routeName.includes('cart') ? 'Open cart' : 'Open account'}</Text>
            </Pressable>
            <Pressable style={styles.secondaryButton} onPress={() => openFallback(navigation, adapter?.routeMap?.shop, 'Shop')}>
              <Text style={styles.secondaryButtonText}>Continue shopping</Text>
            </Pressable>
          </View>
        ) : (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>{isBrowseTab ? 'Shop all' : 'Featured products'}</Text>
            <View style={styles.productGrid}>
              {featured.slice(0, 8).map((item, index) => (
                <Pressable
                  key={(item.title || 'item') + index}
                  style={styles.productCard}
                  onPress={() => navigation.navigate('ProductDetail', { item, adapter })}
                >
                  {item.image ? <Image source={{ uri: item.image }} style={styles.productImage} /> : <View style={styles.productImagePlaceholder} />}
                  <Text style={styles.productTitle} numberOfLines={2}>{item.title}</Text>
                  {item.subtitle ? <Text style={styles.productPrice}>{item.subtitle}</Text> : null}
                </Pressable>
              ))}
            </View>
          </View>
        )}

        {quickLinks.length ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Quick actions</Text>
            <View style={styles.quickList}>
              {quickLinks.slice(0, 4).map((item) => (
                <Pressable key={item.title} style={styles.quickRow} onPress={() => openFallback(navigation, item.href, item.title)}>
                  <View style={styles.quickCopy}>
                    <Text style={styles.quickTitle}>{item.title}</Text>
                    {item.subtitle ? <Text style={styles.quickMeta}>{item.subtitle}</Text> : null}
                  </View>
                  <Text style={styles.quickAction}>Open</Text>
                </Pressable>
              ))}
            </View>
          </View>
        ) : null}

        {payloadResponse.error ? <Text style={styles.errorText}>{payloadResponse.error}</Text> : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function openFallback(navigation, url, title) {
  if (!url) return;
  navigation.navigate('FallbackBrowser', { url, title });
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: generated.theme.background },
  content: { padding: 18, gap: 18, paddingBottom: 32 },
  heroCard: {
    borderRadius: 26,
    padding: 18,
    gap: 14,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0'
  },
  heroCopy: { gap: 8 },
  heroImage: { width: '100%', height: 210, borderRadius: 18, backgroundColor: '#eef2f7' },
  kicker: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: '#eef2ff',
    color: generated.theme.primary,
    fontSize: 11,
    fontWeight: '800'
  },
  title: { color: generated.theme.text, fontSize: 28, fontWeight: '900' },
  summary: { color: '#526070', lineHeight: 22 },
  searchRow: { flexDirection: 'row', gap: 10 },
  searchInput: {
    flex: 1,
    minHeight: 48,
    borderRadius: 16,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: '#dbe4ee',
    backgroundColor: '#ffffff',
    color: generated.theme.text
  },
  searchButton: {
    minWidth: 92,
    minHeight: 48,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center'
  },
  searchButtonText: { color: '#ffffff', fontWeight: '900' },
  section: { gap: 12 },
  sectionTitle: { color: generated.theme.text, fontSize: 18, fontWeight: '800' },
  chipRow: { flexDirection: 'row', gap: 10 },
  chip: {
    width: 148,
    minHeight: 84,
    padding: 14,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#dbe4ee',
    backgroundColor: '#ffffff',
    justifyContent: 'space-between'
  },
  chipTitle: { color: generated.theme.text, fontWeight: '800' },
  chipMeta: { color: '#64748b', fontSize: 12, lineHeight: 18 },
  productGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  productCard: {
    width: '47%',
    borderRadius: 20,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    overflow: 'hidden'
  },
  productImage: { width: '100%', height: 146, backgroundColor: '#eef2f7' },
  productImagePlaceholder: { width: '100%', height: 146, backgroundColor: '#eef2f7' },
  productTitle: { color: generated.theme.text, fontWeight: '800', paddingHorizontal: 12, paddingTop: 12 },
  productPrice: { color: generated.theme.primary, fontWeight: '800', paddingHorizontal: 12, paddingTop: 6, paddingBottom: 14 },
  quickList: {
    borderRadius: 20,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    overflow: 'hidden'
  },
  quickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#eef2f7'
  },
  quickCopy: { flex: 1, gap: 4 },
  quickTitle: { color: generated.theme.text, fontWeight: '800' },
  quickMeta: { color: '#64748b', lineHeight: 18 },
  quickAction: { color: generated.theme.primary, fontWeight: '800' },
  utilityPanel: {
    borderRadius: 22,
    padding: 18,
    gap: 12,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0'
  },
  utilityText: { color: '#526070', lineHeight: 22 },
  primaryButton: {
    minHeight: 48,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center'
  },
  primaryButtonText: { color: '#ffffff', fontWeight: '900' },
  secondaryButton: {
    minHeight: 46,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#dbe4ee',
    backgroundColor: '#f8fafc'
  },
  secondaryButtonText: { color: generated.theme.text, fontWeight: '800' },
  errorText: { color: '#b91c1c', lineHeight: 20 },
  emptyState: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 8 },
  emptyTitle: { color: generated.theme.text, fontSize: 24, fontWeight: '900' },
  emptyText: { color: '#64748b', textAlign: 'center', lineHeight: 22 }
});
`;
}

function expoNativeProductScreen() {
  return `import React, { useMemo } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import generated from '../config/generated.json';
import useAppStore from '../store/useAppStore';
import { normalizeProduct } from '../utils/catalog';

export default function NativeProductScreen({ navigation, route }) {
  const selectedProduct = useAppStore((state) => state.selectedProduct);
  const addToCart = useAppStore((state) => state.addToCart);
  const toggleSaved = useAppStore((state) => state.toggleSaved);
  const saved = useAppStore((state) => state.saved);
  const item = useMemo(() => normalizeProduct(route.params?.item || selectedProduct || {}), [route.params?.item, selectedProduct]);
  const adapter = route.params?.adapter || generated.nativeApp.platformAdapter;
  const productUrl = item.href || adapter?.routeMap?.shop || generated.sourceUrl;
  const cartUrl = adapter?.routeMap?.cart || productUrl;
  const accountUrl = adapter?.routeMap?.account || generated.sourceUrl;
  const isSaved = saved.some((entry) => entry.id === item.id);

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView contentContainerStyle={styles.content}>
        {item.image ? <Image source={{ uri: item.image }} style={styles.image} /> : <View style={styles.imagePlaceholder} />}
        <View style={styles.copy}>
          <Text style={styles.title}>{item.title || 'Product'}</Text>
          {item.subtitle ? <Text style={styles.price}>{item.subtitle}</Text> : null}
          <Text style={styles.description}>{stripMarkup(item.description) || 'This native detail screen keeps product browsing inside the app, while checkout stays connected to the secure store session.'}</Text>
        </View>

        <View style={styles.actionStack}>
          <Pressable style={[styles.primaryButton, { backgroundColor: generated.theme.primary }]} onPress={() => addToCart(item)}>
            <Text style={styles.primaryButtonText}>Add to cart</Text>
          </Pressable>
          <Pressable style={styles.secondaryButton} onPress={() => navigation.navigate('HomeTabs', { screen: 'Cart' })}>
            <Text style={styles.secondaryButtonText}>Go to cart</Text>
          </Pressable>
          <Pressable style={styles.secondaryButton} onPress={() => toggleSaved(item)}>
            <Text style={styles.secondaryButtonText}>{isSaved ? 'Remove saved' : 'Save item'}</Text>
          </Pressable>
          <Pressable style={styles.secondaryButton} onPress={() => navigation.navigate('FallbackBrowser', { url: productUrl, title: item.title || 'Product' })}>
            <Text style={styles.secondaryButtonText}>Open live page</Text>
          </Pressable>
          <Pressable style={styles.secondaryButton} onPress={() => navigation.navigate('FallbackBrowser', { url: accountUrl, title: 'Account' })}>
            <Text style={styles.secondaryButtonText}>Account</Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function stripMarkup(value) {
  return String(value || '').replace(/<[^>]+>/g, ' ').replace(/\\s+/g, ' ').trim();
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: generated.theme.background },
  content: { padding: 18, gap: 18, paddingBottom: 32 },
  image: { width: '100%', height: 360, borderRadius: 24, backgroundColor: '#eef2f7' },
  imagePlaceholder: { width: '100%', height: 360, borderRadius: 24, backgroundColor: '#eef2f7' },
  copy: { gap: 10 },
  title: { color: generated.theme.text, fontSize: 28, fontWeight: '900' },
  price: { color: generated.theme.primary, fontSize: 18, fontWeight: '900' },
  description: { color: '#526070', lineHeight: 22 },
  actionStack: { gap: 10 },
  primaryButton: {
    minHeight: 48,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center'
  },
  primaryButtonText: { color: '#ffffff', fontWeight: '900' },
  secondaryButton: {
    minHeight: 46,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#dbe4ee',
    backgroundColor: '#ffffff'
  },
  secondaryButtonText: { color: generated.theme.text, fontWeight: '800' }
});
`;
}

function expoDetailScreen() {
  return `import React, { useMemo } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import generated from '../config/generated.json';
import useStore from '../store/useStore';
import { normalizeProduct } from '../utils/catalog';
import { extractImageCandidate, resolveImageUrl } from '../utils/imageResolver';

export default function DetailScreen({ navigation, route }) {
  const selectedProduct = useStore((state) => state.selectedProduct);
  const addToCart = useStore((state) => state.addToCart);
  const item = useMemo(() => normalizeProduct(route.params?.item || selectedProduct || {}), [route.params?.item, selectedProduct]);
  const imageUri = resolveImageUrl(extractImageCandidate(item), generated.sourceUrl);
  const liveUrl = item.href || generated.nativeApp.platformAdapter?.routeMap?.shop || generated.sourceUrl;

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView contentContainerStyle={styles.content}>
        <Image source={{ uri: imageUri }} style={styles.image} />
        <View style={styles.copy}>
          <Text style={styles.title}>{item.title || 'Product'}</Text>
          {item.subtitle ? <Text style={styles.price}>{item.subtitle}</Text> : null}
          <Text style={styles.description}>{item.description || 'This detail screen is backed by template state, so product selection and cart actions work even when the parser only found partial site data.'}</Text>
        </View>
        <View style={styles.actionStack}>
          <Pressable style={[styles.primaryButton, { backgroundColor: generated.theme.primary }]} onPress={() => addToCart(item)}>
            <Text style={styles.primaryButtonText}>Add to cart</Text>
          </Pressable>
          <Pressable style={styles.secondaryButton} onPress={() => navigation.navigate('Cart')}>
            <Text style={styles.secondaryButtonText}>Go to cart</Text>
          </Pressable>
          <Pressable style={styles.secondaryButton} onPress={() => navigation.navigate('FallbackBrowser', { url: liveUrl, title: item.title || 'Product' })}>
            <Text style={styles.secondaryButtonText}>Open live page</Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: generated.theme.background },
  content: { padding: 18, gap: 18, paddingBottom: 32 },
  image: { width: '100%', height: 360, borderRadius: 24, backgroundColor: '#eef2f7' },
  copy: { gap: 10 },
  title: { color: generated.theme.text, fontSize: 28, fontWeight: '900' },
  price: { color: generated.theme.primary, fontSize: 18, fontWeight: '900' },
  description: { color: '#526070', lineHeight: 22 },
  actionStack: { gap: 10 },
  primaryButton: { minHeight: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  primaryButtonText: { color: '#ffffff', fontWeight: '900' },
  secondaryButton: { minHeight: 46, borderRadius: 16, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#dbe4ee', backgroundColor: '#ffffff' },
  secondaryButtonText: { color: generated.theme.text, fontWeight: '800' }
});
`;
}

function expoFallbackBrowserScreen() {
  return `import React, { useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import generated from '../config/generated.json';

export default function FallbackBrowserScreen({ route }) {
  const insets = useSafeAreaInsets();
  const [loading, setLoading] = useState(true);
  const webViewRef = useRef(null);
  const targetUrl = route.params?.url || generated.sourceUrl;
  const host = useMemo(() => {
    try {
      return new URL(targetUrl).hostname;
    } catch {
      return targetUrl;
    }
  }, [targetUrl]);

  return (
    <View style={[styles.container, { paddingTop: Math.max(insets.top, 8) }]}>
      <View style={styles.notice}>
        <View style={styles.noticeCopy}>
          <Text style={styles.noticeTitle}>Fallback page</Text>
          <Text style={styles.noticeText} numberOfLines={1}>{host}</Text>
        </View>
        <Pressable style={styles.reloadButton} onPress={() => webViewRef.current?.reload()}>
          <Text style={styles.reloadText}>Reload</Text>
        </Pressable>
      </View>
      {loading && (
        <View style={styles.loadingBar}>
          <ActivityIndicator color={generated.theme.primary} />
          <Text style={styles.loadingText}>Loading fallback page</Text>
        </View>
      )}
      <WebView
        ref={webViewRef}
        source={{ uri: targetUrl }}
        style={styles.webview}
        onLoadStart={() => setLoading(true)}
        onLoadEnd={() => setLoading(false)}
        javaScriptEnabled
        domStorageEnabled
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#ffffff' },
  webview: { flex: 1, backgroundColor: '#ffffff' },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0'
  },
  noticeCopy: { flex: 1, paddingRight: 12 },
  noticeTitle: { color: generated.theme.text, fontWeight: '800' },
  noticeText: { color: '#64748b', marginTop: 2 },
  reloadButton: {
    minHeight: 36,
    paddingHorizontal: 14,
    borderRadius: 999,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#dbe4ee',
    alignItems: 'center',
    justifyContent: 'center'
  },
  reloadText: { color: generated.theme.primary, fontWeight: '800' },
  loadingBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#eef2f7'
  },
  loadingText: { color: '#64748b' }
});
`;
}

function expoNativeRenderer() {
  return `import React from 'react';
import { Alert, Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import * as Linking from 'expo-linking';
import { pickDocument, pickImage } from '../services/deviceFeatures';
import useAppStore from '../store/useAppStore';
import { normalizeProduct } from '../utils/catalog';

export default function NativeRenderer({ components, navigation, theme, payload, fallbackUrl, screenTitle }) {
  const selectProduct = useAppStore((state) => state.selectProduct);
  const addToCart = useAppStore((state) => state.addToCart);
  return (
    <View style={styles.stack}>
      {components.map((component) => (
        <Block
          key={component.id}
          component={component}
          navigation={navigation}
          theme={theme}
          payload={payload}
          fallbackUrl={fallbackUrl}
          screenTitle={screenTitle}
          selectProduct={selectProduct}
          addToCart={addToCart}
        />
      ))}
    </View>
  );
}

function Block({ component, navigation, theme, payload, fallbackUrl, screenTitle, selectProduct, addToCart }) {
  if (component.nativeType === 'hero') return <HeroBlock component={component} navigation={navigation} theme={theme} fallbackUrl={fallbackUrl} screenTitle={screenTitle} />;
  if (component.nativeType === 'button-group' || component.nativeType === 'nav-bar') return <ActionBlock component={component} navigation={navigation} theme={theme} fallbackUrl={fallbackUrl} screenTitle={screenTitle} />;
  if (component.nativeType === 'card-grid') return <CardGridBlock component={component} navigation={navigation} theme={theme} fallbackUrl={fallbackUrl} screenTitle={screenTitle} payload={payload} selectProduct={selectProduct} addToCart={addToCart} />;
  if (component.nativeType === 'list') return <ListBlock component={component} navigation={navigation} theme={theme} fallbackUrl={fallbackUrl} screenTitle={screenTitle} payload={payload} selectProduct={selectProduct} />;
  if (component.nativeType === 'media-strip') return <MediaStripBlock component={component} />;
  if (component.nativeType === 'form') return <FormBlock component={component} navigation={navigation} theme={theme} fallbackUrl={fallbackUrl} screenTitle={screenTitle} />;
  return <InfoBlock component={component} />;
}

function HeroBlock({ component, navigation, theme, fallbackUrl, screenTitle }) {
  const actions = component.items || [];
  return (
    <View style={[styles.hero, { borderColor: colorAlpha(theme.primary, 0.18) }]}>
      {component.label ? <Text style={styles.heroTitle}>{component.label}</Text> : null}
      {component.text ? <Text style={styles.heroText}>{component.text}</Text> : null}
      {actions.length ? (
        <View style={styles.heroActions}>
          {actions.slice(0, 2).map((item) => (
            <Pressable
              key={item.title}
              style={[styles.primaryButton, { backgroundColor: theme.primary }]}
              onPress={() => openTarget({ navigation, item, url: item.href || fallbackUrl, title: screenTitle })}
            >
              <Text style={styles.primaryButtonText}>{item.title}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

function ActionBlock({ component, navigation, theme, fallbackUrl, screenTitle }) {
  return (
    <View style={styles.section}>
      {component.label ? <Text style={styles.sectionTitle}>{component.label}</Text> : null}
      <View style={styles.actionGrid}>
        {(component.items || []).slice(0, 4).map((item) => (
          <Pressable
            key={item.title}
            style={styles.actionCard}
            onPress={() => openTarget({ navigation, item, url: item.href || fallbackUrl, title: item.title || screenTitle })}
          >
            <Text style={[styles.actionTitle, { color: theme.text }]}>{item.title}</Text>
            {item.badge ? <Text style={[styles.actionMeta, { color: theme.primary }]}>{item.badge}</Text> : null}
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function CardGridBlock({ component, navigation, theme, fallbackUrl, screenTitle, payload, selectProduct, addToCart }) {
  const items = payload && payload.length ? payload.slice(0, 6) : component.items || [];
  return (
    <View style={styles.section}>
      {component.label ? <Text style={styles.sectionTitle}>{component.label}</Text> : null}
      <View style={styles.cardGrid}>
        {items.map((item, index) => (
          <View key={item.title + index} style={styles.card}>
            <Pressable onPress={() => openTarget({ navigation, item, url: item.href || fallbackUrl, title: item.title || screenTitle, selectProduct })}>
              {item.image ? <Image source={{ uri: item.image }} style={styles.cardImage} /> : null}
              <Text style={styles.cardTitle} numberOfLines={2}>{item.title}</Text>
              {item.subtitle ? <Text style={styles.cardMeta} numberOfLines={2}>{item.subtitle}</Text> : null}
            </Pressable>
            <Pressable style={[styles.inlineButton, { backgroundColor: theme.primary }]} onPress={() => addToCart(normalizeProduct(item, index))}>
              <Text style={styles.inlineButtonText}>Add to cart</Text>
            </Pressable>
          </View>
        ))}
      </View>
    </View>
  );
}

function ListBlock({ component, navigation, theme, fallbackUrl, screenTitle, payload, selectProduct }) {
  const items = payload && payload.length ? payload.slice(0, 8) : component.items || [];
  return (
    <View style={styles.section}>
      {component.label ? <Text style={styles.sectionTitle}>{component.label}</Text> : null}
      <View style={styles.listPanel}>
        {items.map((item, index) => (
          <Pressable
            key={item.title + index}
            style={styles.listRow}
            onPress={() => openTarget({ navigation, item, url: item.href || fallbackUrl, title: item.title || screenTitle, selectProduct })}
          >
            <View style={styles.listCopy}>
              <Text style={styles.listTitle}>{item.title}</Text>
              {item.subtitle || item.description ? (
                <Text style={styles.listMeta} numberOfLines={2}>{item.subtitle || item.description}</Text>
              ) : null}
            </View>
            <Text style={[styles.listArrow, { color: theme.primary }]}>Open</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function MediaStripBlock({ component }) {
  return (
    <View style={styles.section}>
      {component.label ? <Text style={styles.sectionTitle}>{component.label}</Text> : null}
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <View style={styles.mediaStrip}>
          {(component.items || []).map((item, index) => (
            <View style={styles.mediaCard} key={item.image + index}>
              {item.image ? <Image source={{ uri: item.image }} style={styles.mediaImage} /> : null}
              <Text style={styles.mediaText} numberOfLines={1}>{item.title}</Text>
            </View>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

function FormBlock({ component, navigation, theme, fallbackUrl, screenTitle }) {
  return (
    <View style={styles.formPanel}>
      {component.label ? <Text style={styles.sectionTitle}>{component.label}</Text> : null}
      {(component.fields || []).map((field) => (
        <View key={field.name} style={styles.inputWrap}>
          <Text style={styles.inputLabel}>{field.label}</Text>
          <TextInput
            style={styles.input}
            placeholder={field.placeholder || field.label}
            placeholderTextColor="#94a3b8"
            secureTextEntry={field.type === 'password'}
          />
        </View>
      ))}
      <View style={styles.formActions}>
        <Pressable style={[styles.primaryButton, { backgroundColor: theme.primary, flex: 1 }]} onPress={() => openTarget({ navigation, url: component.action || fallbackUrl, title: screenTitle })}>
          <Text style={styles.primaryButtonText}>Continue</Text>
        </Pressable>
        <Pressable style={styles.secondaryButton} onPress={async () => {
          try {
            await pickDocument();
            Alert.alert('File upload', 'Document picker is wired and ready for deeper form mapping.');
          } catch {
            Alert.alert('File upload', 'Document picker could not open on this device.');
          }
        }}>
          <Text style={styles.secondaryButtonText}>File</Text>
        </Pressable>
        <Pressable style={styles.secondaryButton} onPress={async () => {
          try {
            await pickImage();
            Alert.alert('Camera', 'Image picker is wired and ready for native upload flows.');
          } catch {
            Alert.alert('Camera', 'Image picker could not open on this device.');
          }
        }}>
          <Text style={styles.secondaryButtonText}>Camera</Text>
        </Pressable>
      </View>
    </View>
  );
}

function InfoBlock({ component }) {
  return (
    <View style={styles.infoPanel}>
      {component.label ? <Text style={styles.sectionTitle}>{component.label}</Text> : null}
      {component.text ? <Text style={styles.infoText}>{component.text}</Text> : null}
    </View>
  );
}

function openTarget({ navigation, item, url, title, selectProduct }) {
  const normalized = item ? normalizeProduct(item) : null;
  const lowerTitle = String(item?.title || title || '').toLowerCase();
  if (/cart/.test(lowerTitle)) {
    navigateToTab(navigation, 'Cart');
    return;
  }
  if (/saved|wishlist|favorite/.test(lowerTitle)) {
    navigateToTab(navigation, 'Saved');
    return;
  }
  if (/shop|browse|catalog|open app|open my app/.test(lowerTitle)) {
    navigateToTab(navigation, 'Shop');
    return;
  }
  if (/home/.test(lowerTitle)) {
    navigateToTab(navigation, 'Home');
    return;
  }
  if (normalized?.kind === 'product' || /\/products?(\/|$)/i.test(String(url || ''))) {
    selectProduct?.(normalized);
    navigation.navigate('ProductDetail', { item: normalized });
    return;
  }
  if (!url) return;
  if (/^https?:\\/\\//i.test(url)) {
    navigation.navigate('FallbackBrowser', { url, title });
    return;
  }
  Linking.openURL(url).catch(() => {});
}

function navigateToTab(navigation, routeName) {
  navigation.navigate(routeName);
  navigation.getParent()?.navigate(routeName);
}

function colorAlpha(hex, alpha) {
  const cleaned = String(hex || '#2563eb').replace('#', '');
  const normalized = cleaned.length === 3 ? cleaned.split('').map((part) => part + part).join('') : cleaned.slice(0, 6);
  const r = Number.parseInt(normalized.slice(0, 2), 16);
  const g = Number.parseInt(normalized.slice(2, 4), 16);
  const b = Number.parseInt(normalized.slice(4, 6), 16);
  return 'rgba(' + r + ', ' + g + ', ' + b + ', ' + alpha + ')';
}

const styles = StyleSheet.create({
  stack: { gap: 16 },
  section: { gap: 10 },
  sectionTitle: { color: '#172033', fontSize: 18, fontWeight: '800' },
  hero: {
    padding: 18,
    borderRadius: 22,
    borderWidth: 1,
    backgroundColor: '#ffffff',
    gap: 10
  },
  heroTitle: { color: '#172033', fontSize: 26, fontWeight: '900', lineHeight: 30 },
  heroText: { color: '#526070', lineHeight: 22 },
  heroActions: { gap: 10, marginTop: 4 },
  primaryButton: {
    minHeight: 48,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16
  },
  primaryButtonText: { color: '#ffffff', fontWeight: '900' },
  actionGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  actionCard: {
    minWidth: '47%',
    padding: 14,
    borderRadius: 18,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    gap: 4
  },
  actionTitle: { fontWeight: '800' },
  actionMeta: { fontSize: 12, fontWeight: '700' },
  cardGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  card: {
    width: '47%',
    borderRadius: 18,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    overflow: 'hidden',
    paddingBottom: 12
  },
  cardImage: { width: '100%', height: 122, backgroundColor: '#eef2f7' },
  cardTitle: { color: '#172033', fontWeight: '800', paddingHorizontal: 12, paddingTop: 12 },
  cardMeta: { color: '#64748b', paddingHorizontal: 12, paddingTop: 4, paddingBottom: 12, lineHeight: 18 },
  inlineButton: {
    marginHorizontal: 12,
    minHeight: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center'
  },
  inlineButtonText: { color: '#ffffff', fontWeight: '800' },
  listPanel: {
    borderRadius: 18,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    overflow: 'hidden'
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#eef2f7'
  },
  listCopy: { flex: 1, gap: 4 },
  listTitle: { color: '#172033', fontWeight: '700' },
  listMeta: { color: '#64748b', lineHeight: 18 },
  listArrow: { fontWeight: '800' },
  mediaStrip: { flexDirection: 'row', gap: 12 },
  mediaCard: { width: 170, gap: 8 },
  mediaImage: { width: 170, height: 120, borderRadius: 18, backgroundColor: '#eef2f7' },
  mediaText: { color: '#172033', fontWeight: '700' },
  formPanel: {
    padding: 16,
    borderRadius: 18,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    gap: 12
  },
  inputWrap: { gap: 6 },
  inputLabel: { color: '#475569', fontSize: 12, fontWeight: '800', textTransform: 'uppercase' },
  input: {
    minHeight: 46,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#dbe4ee',
    backgroundColor: '#f8fafc',
    paddingHorizontal: 14,
    color: '#172033'
  },
  formActions: { flexDirection: 'row', gap: 10 },
  secondaryButton: {
    minWidth: 72,
    minHeight: 48,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#dbe4ee',
    backgroundColor: '#f8fafc'
  },
  secondaryButtonText: { color: '#172033', fontWeight: '800' },
  infoPanel: {
    padding: 16,
    borderRadius: 18,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    gap: 8
  },
  infoText: { color: '#526070', lineHeight: 22 }
});
`;
}

function expoUseCachedPayload() {
  return `import { useEffect, useState } from 'react';
import { fetchScreenPayload } from '../services/apiClient';
import { getCachedValue, setCachedValue } from '../services/cacheStore';

export function useCachedPayload({ screen, baseUrl, platformAdapter, refreshNonce }) {
  const [payload, setPayload] = useState(null);
  const [loading, setLoading] = useState(Boolean(screen?.dataSource?.endpoint || platformAdapter?.platform));
  const [error, setError] = useState('');

  async function refresh() {
    if (!screen || ((!screen?.dataSource?.endpoint && !platformAdapter?.platform) || screen?.dataSource?.type === 'fallback-web')) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setError('');
    try {
      const cacheKey = screen?.dataSource?.cacheKey || 'screen:' + screen.id;
      const cached = await getCachedValue(cacheKey);
      if (cached) setPayload(cached);
      const next = await fetchScreenPayload({ screen, baseUrl, platformAdapter });
      if (next) {
        setPayload(next);
        await setCachedValue(cacheKey, next);
      }
    } catch (cause) {
      setError(cause.message || 'Could not load live data for this screen.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    refresh();
  }, [screen?.id, refreshNonce]);

  return { payload, loading, error, refresh };
}
`;
}

function expoApiClient() {
  return `export async function fetchScreenPayload({ screen, baseUrl, platformAdapter }) {
  const endpoint = resolveEndpoint({ screen, baseUrl, platformAdapter });
  const target = absolutize(endpoint, baseUrl);
  if (!target) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);

  try {
    const response = await fetch(target, {
      method: 'GET',
      headers: { Accept: 'application/json, text/plain, */*' },
      signal: controller.signal
    });
    const contentType = String(response.headers.get('content-type') || '');
    if (!response.ok || !/json/i.test(contentType)) return null;
    const json = await response.json();
    return normalizePayload(json);
  } finally {
    clearTimeout(timer);
  }
}

function normalizePayload(value) {
  if (Array.isArray(value)) return { items: value.map(toItem) };
  if (Array.isArray(value?.products)) return { items: value.products.map(toShopifyProduct) };
  if (Array.isArray(value?.collections)) return { items: value.collections.map(toShopifyCollection) };
  if (Array.isArray(value?.items)) return { items: value.items.map(toItem) };
  if (Array.isArray(value?.data)) return { items: value.data.map(toItem) };
  return null;
}

function resolveEndpoint({ screen, baseUrl, platformAdapter }) {
  if (platformAdapter?.platform === 'shopify') {
    const route = normalizeRoute(screen?.route || screen?.title || '');
    if (/shop|browse|discover/.test(route)) return platformAdapter.endpoints?.catalogProducts;
    if (/saved|favorite|wishlist/.test(route)) return platformAdapter.endpoints?.featuredProducts;
    if (/cart|account|profile/.test(route)) return null;
    return platformAdapter.endpoints?.featuredProducts || platformAdapter.endpoints?.catalogProducts;
  }

  return screen?.dataSource?.endpoint || null;
}

function toItem(entry, index) {
  if (typeof entry === 'string') return { title: entry };
  if (!entry || typeof entry !== 'object') return { title: 'Item ' + (index + 1) };
  return {
    id: String(entry.id || entry.handle || entry.slug || 'item-' + (index + 1)),
    title: String(entry.title || entry.name || entry.label || 'Item ' + (index + 1)),
    subtitle: entry.subtitle ? String(entry.subtitle) : entry.price ? String(entry.price) : null,
    description: entry.description ? String(entry.description) : null,
    image: entry.image || entry.imageUrl || entry.thumbnail || null,
    href: entry.href || entry.url || null,
    price: entry.price ? Number(entry.price) || null : null,
    kind: entry.kind || null
  };
}

function toShopifyProduct(entry, index) {
  const price = entry?.variants?.[0]?.price;
  const image = entry?.image?.src || entry?.images?.[0]?.src || null;
  return {
    id: String(entry?.id || entry?.handle || 'product-' + (index + 1)),
    title: String(entry?.title || 'Product ' + (index + 1)),
    subtitle: price ? formatPrice(price) : entry?.vendor ? String(entry.vendor) : null,
    description: stripMarkup(entry?.body_html || entry?.body || ''),
    image,
    href: entry?.handle ? '/products/' + entry.handle : null,
    price: price ? Number(price) : null,
    kind: 'product'
  };
}

function toShopifyCollection(entry, index) {
  return {
    title: String(entry?.title || 'Collection ' + (index + 1)),
    subtitle: entry?.handle ? entry.handle.replace(/[-_]+/g, ' ') : null,
    description: stripMarkup(entry?.body_html || ''),
    image: entry?.image?.src || null,
    href: entry?.handle ? '/collections/' + entry.handle : null,
    kind: 'collection'
  };
}

function stripMarkup(value) {
  return String(value || '').replace(/<[^>]+>/g, ' ').replace(/\\s+/g, ' ').trim();
}

function formatPrice(value) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? '$' + numeric.toFixed(2) : String(value);
}

function normalizeRoute(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function absolutize(value, baseUrl) {
  try {
    return new URL(value, baseUrl).toString();
  } catch {
    return null;
  }
}
`;
}

function expoCacheStore() {
  return `import AsyncStorage from '@react-native-async-storage/async-storage';

export async function getCachedValue(key) {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export async function setCachedValue(key, value) {
  try {
    await AsyncStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore local cache failures.
  }
}
`;
}

function expoDeviceFeatures() {
  return `import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';

export async function pickDocument() {
  return DocumentPicker.getDocumentAsync({ multiple: false, copyToCacheDirectory: true });
}

export async function pickImage() {
  const permission = await ImagePicker.requestCameraPermissionsAsync();
  if (permission.status !== 'granted') {
    throw new Error('Camera permission not granted');
  }
  return ImagePicker.launchCameraAsync({
    allowsEditing: true,
    quality: 0.82
  });
}
`;
}

function expoNotifications() {
  return `import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';
import { Platform } from 'react-native';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false
  })
});

export async function configureNotifications() {
  if (!Device.isDevice) return null;

  const permission = await Notifications.getPermissionsAsync();
  let finalStatus = permission.status;
  if (finalStatus !== 'granted') {
    const request = await Notifications.requestPermissionsAsync();
    finalStatus = request.status;
  }
  if (finalStatus !== 'granted') return null;

  const token = await Notifications.getDevicePushTokenAsync();
  const platformApiUrl = Constants.expoConfig?.extra?.platformApiUrl;
  const siteUrl = Constants.expoConfig?.extra?.sourceUrl;

  if (platformApiUrl && siteUrl && token?.data) {
    await fetch(platformApiUrl + '/api/notifications/register-token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        siteUrl,
        token: token.data,
        platform: Platform.OS
      })
    });
  }

  return token?.data || null;
}
`;
}

function generatedMobileReadme(appName) {
  return `# ${appName}

Generated Expo native app scaffold prepared for Android APK and Play Store AAB builds.

## What is inside

- Native screens reconstructed from the website DOM schema
- Connected platform adapter support for Shopify-style storefronts
- Native navigation using React Navigation
- Cached data layer using AsyncStorage
- Camera and file upload helpers
- Push notification registration hook
- Selective WebView fallback only for unsupported pages

## Local run

\`\`\`bash
npm install
npm run start
\`\`\`

## Android outputs

\`\`\`bash
npm run build:apk
npm run build:aab
\`\`\`
`;
}

function pwaServiceWorker() {
  return `const CACHE_NAME = 'generated-pwa-v2';
const ASSETS = ['/', '/offline.html', '/manifest.json'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        const clone = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        return response;
      })
      .catch(() => caches.match(event.request).then((cached) => cached || caches.match('/offline.html')))
  );
});
`;
}

function pwaOfflineHtml(appName, theme) {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${appName} Offline</title>
    <style>
      body {
        margin: 0;
        font-family: Arial, sans-serif;
        background: ${theme.background};
        color: ${theme.text};
        min-height: 100vh;
        display: grid;
        place-items: center;
        padding: 24px;
      }
      main { max-width: 520px; }
      h1 { color: ${theme.primary}; }
    </style>
  </head>
  <body>
    <main>
      <h1>${appName}</h1>
      <p>You are offline. The native app keeps its last known content locally and will revalidate in the background when connectivity returns.</p>
    </main>
  </body>
</html>
`;
}

function pwaReadme(appName) {
  return `# ${appName} PWA Assets

Copy these files into your web app public directory.

- \`manifest.json\`
- \`service-worker.js\`
- \`offline.html\`
`;
}

function slugify(value) {
  return String(value || 'generated-app')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'generated-app';
}

function buildAndroidPackage(url, slug) {
  const host = safeHostname(url)
    .split('.')
    .filter(Boolean)
    .map((part) => part.replace(/[^a-z0-9]/gi, '').toLowerCase())
    .filter(Boolean);

  const reversedHost = host.reverse().map((part) => normalizePackageSegment(part));
  const appPart = normalizePackageSegment(slug.replace(/-/g, ''));
  const parts = [...reversedHost, appPart].filter(Boolean);
  const packageName = parts.join('.');

  return packageName.length ? packageName : 'com.generated.app';
}

function normalizePackageSegment(value) {
  const cleaned = value.replace(/[^a-z0-9_]/g, '');
  if (!cleaned) return 'app';
  if (!/^[a-z]/.test(cleaned)) return `a${cleaned}`;
  return cleaned;
}

function safeHostname(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return 'generated.app';
  }
}
