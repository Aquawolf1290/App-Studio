import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Apple,
  BarChart3,
  Bell,
  Bot,
  CheckCircle2,
  Clipboard,
  CreditCard,
  Download,
  ExternalLink,
  Gauge,
  Layers3,
  Loader2,
  Palette,
  Plus,
  Save,
  Smartphone,
  Sparkles,
  Store,
  Trash2,
  WifiOff
} from 'lucide-react';
import {
  convertSite,
  getAndroidStatus,
  getAndroidSystem,
  getPreviewUrl,
  normalizePublicUrl,
  shouldUseDirectPreview,
  startAndroidBuild
} from './api';

const STORAGE_KEY = 'ai-app-builder-workspace-v2';
const liveBuildStatuses = new Set(['queued', 'new', 'pending', 'in-queue', 'in-progress', 'preparing', 'submitting', 'building']);

const defaultConfig = {
  appName: 'My App',
  url: '',
  device: 'pixel',
  previewMode: 'android',
  preview: {
    platformDifferences: false
  },
  network: 'online',
  theme: {
    primary: '#2563eb',
    background: '#ffffff',
    text: '#172033',
    accent: '#14b8a6'
  },
  shell: {
    mode: 'hybrid',
    header: 'branded',
    bottomNav: true,
    launchScreen: 'native-home'
  },
  navigation: [
    { id: createId(), label: 'Home', href: '', icon: 'home' },
    { id: createId(), label: 'Browse', href: '', icon: 'compass' }
  ],
  plugins: {
    push: true,
    chatbot: false,
    payments: false,
    analytics: true,
    offline: false,
    auth: false
  }
};

const pluginMeta = {
  push: { label: 'Push', icon: Bell },
  chatbot: { label: 'AI Chatbot', icon: Bot },
  payments: { label: 'Payments', icon: CreditCard },
  analytics: { label: 'Analytics', icon: BarChart3 },
  offline: { label: 'Offline', icon: WifiOff },
  auth: { label: 'Auth', icon: CheckCircle2 }
};

const sharedPreviewDesignSystem = {
  spacing: {
    frameInsetTop: '18px',
    frameInsetSide: '10px',
    frameInsetBottom: '10px',
    content: '14px',
    card: '14px',
    section: '12px'
  },
  typography: {
    title: '1.6rem',
    body: '0.82rem',
    caption: '0.72rem',
    strong: '0.95rem'
  },
  colors: {
    shell: 'linear-gradient(145deg, #0b1220, #172033 52%, #020617)',
    screen: '#ffffff',
    content: 'linear-gradient(180deg, #f8fafc 0%, #eef4fb 100%)',
    statusText: '#172033',
    inverseStatusText: '#ffffff'
  },
  borderRadius: {
    frame: '32px',
    screen: '22px',
    card: '18px',
    chip: '999px'
  },
  shadows: {
    frame: '0 28px 80px rgba(23, 32, 51, 0.22)',
    card: '0 10px 24px rgba(15, 23, 42, 0.04)',
    hero: '0 12px 28px rgba(15, 23, 42, 0.06)'
  },
  layout: {
    width: '380px',
    height: '812px'
  }
};

export default function App() {
  const [config, setConfig] = useState(defaultConfig);
  const [selectedPanel, setSelectedPanel] = useState('design');
  const [mobileInspectorOpen, setMobileInspectorOpen] = useState(false);
  const [mobileProductionOpen, setMobileProductionOpen] = useState(false);
  const [result, setResult] = useState(null);
  const [androidBuilds, setAndroidBuilds] = useState(null);
  const [status, setStatus] = useState('idle');
  const [error, setError] = useState('');
  const [copiedLabel, setCopiedLabel] = useState('');
  const [buildSystem, setBuildSystem] = useState(null);
  const redirectedJobs = useRef(new Set());
  const nativeBlueprint = result?.preview?.nativeApp || null;
  const sharedPreviewModel = useMemo(() => buildPreviewModel({ config, nativeApp: nativeBlueprint }), [config, nativeBlueprint]);
  const [activePreviewRoute, setActivePreviewRoute] = useState(sharedPreviewModel.initialRoute);
  const [activePreviewItem, setActivePreviewItem] = useState(sharedPreviewModel.featuredItem || null);

  useEffect(() => {
    const saved = readStoredWorkspace();
    if (saved) setConfig(normalizePreviewConfig(mergeConfig(defaultConfig, saved.config || saved)));
    if (saved?.result) setResult(saved.result);
    if (saved?.androidBuilds) setAndroidBuilds(saved.androidBuilds);
  }, []);

  useEffect(() => {
    const syncMobilePreview = () => {
      if (!window.matchMedia('(max-width: 860px)').matches) return;
      setConfig((current) => (current.previewMode === 'both' ? { ...current, previewMode: 'android' } : current));
    };

    syncMobilePreview();
    window.addEventListener('resize', syncMobilePreview);
    return () => window.removeEventListener('resize', syncMobilePreview);
  }, []);

  useEffect(() => {
    getAndroidSystem()
      .then((payload) => setBuildSystem(payload.system || null))
      .catch(() => {});
  }, []);

  useEffect(() => {
    writeStoredWorkspace({ config, result, androidBuilds });
  }, [androidBuilds, config, result]);

  useEffect(() => {
    if (!result?.jobId || !hasActiveBuild(androidBuilds)) return undefined;

    const timer = window.setInterval(async () => {
      try {
        const response = await getAndroidStatus(result.jobId);
        setAndroidBuilds(response.androidBuilds);
      } catch (err) {
        setError(err.message);
      }
    }, 8000);

    return () => window.clearInterval(timer);
  }, [androidBuilds, result?.jobId]);

  useEffect(() => {
    const installUrl = androidBuilds?.apk?.installUrl;
    const artifactUrl = androidBuilds?.apk?.artifactUrl;
    if (!result?.jobId || !installUrl || !artifactUrl || redirectedJobs.current.has(result.jobId)) return;
    redirectedJobs.current.add(result.jobId);
  }, [androidBuilds?.apk?.artifactUrl, androidBuilds?.apk?.installUrl, result?.jobId]);

  const canPreview = validateUrl(config.url);
  const builderConfig = useMemo(() => toBuilderConfig(config), [config]);

  useEffect(() => {
    setActivePreviewRoute(sharedPreviewModel.initialRoute);
    setActivePreviewItem(sharedPreviewModel.featuredItem || null);
  }, [sharedPreviewModel.initialRoute, sharedPreviewModel.featuredItem]);

  function updateConfig(patch) {
    setConfig((current) => mergeConfig(current, patch));
  }

  function updateTheme(key, value) {
    setConfig((current) => ({ ...current, theme: { ...current.theme, [key]: value } }));
  }

  function updateShell(key, value) {
    setConfig((current) => ({ ...current, shell: { ...current.shell, [key]: value } }));
  }

  function updatePreviewSetting(key, value) {
    setConfig((current) => ({ ...current, preview: { ...current.preview, [key]: value } }));
  }

  function addNavigationItem() {
    setConfig((current) => ({
      ...current,
      navigation: [
        ...current.navigation,
        { id: createId(), label: `Tab ${current.navigation.length + 1}`, href: current.url, icon: 'link' }
      ]
    }));
  }

  function updateNavigationItem(id, patch) {
    setConfig((current) => ({
      ...current,
      navigation: current.navigation.map((item) => (item.id === id ? { ...item, ...patch } : item))
    }));
  }

  function removeNavigationItem(id) {
    setConfig((current) => ({
      ...current,
      navigation: current.navigation.filter((item) => item.id !== id)
    }));
  }

  function togglePlugin(key) {
    setConfig((current) => ({
      ...current,
      plugins: { ...current.plugins, [key]: !current.plugins[key] }
    }));
  }

  function handlePreviewAction(target, payload) {
    const nextRoute = resolvePreviewRoute(sharedPreviewModel, target);
    if (nextRoute) setActivePreviewRoute(nextRoute);
    if (payload?.title) setActivePreviewItem(payload);
  }

  async function handleAiImprove() {
    setError('');
    if (!canPreview) {
      setError('Enter a valid website URL first.');
      return;
    }

    setStatus('improving');
    try {
      const response = await convertSite({
        url: config.url,
        buildAndroid: false,
        builderConfig
      });
      const nextTheme = resolveSuggestedTheme(response.preview, config.url, config.theme);
      const nextName = resolveSuggestedAppName(response.preview, config.url, config.appName);
      setResult(response);
      setConfig((current) => ({
        ...current,
        appName: nextName,
        theme: { ...current.theme, ...nextTheme }
      }));
    } catch (err) {
      setError(err.message);
    } finally {
      setStatus('idle');
    }
  }

  async function handleExport(type = 'apk') {
    setError('');
    if (!canPreview) {
      setError('Enter a valid website URL first.');
      return;
    }

    setStatus('exporting');
    try {
      const response = await convertSite({
        url: config.url,
        buildAndroid: true,
        buildAndroidType: type,
        builderConfig
      });
      setResult(response);
      setAndroidBuilds(response.androidBuilds || null);
    } catch (err) {
      setError(err.message);
    } finally {
      setStatus('idle');
    }
  }

  async function handleRetryBuild(type) {
    if (!result?.jobId) return;
    setError('');
    setStatus('exporting');
    try {
      const response = await startAndroidBuild(result.jobId, type);
      setAndroidBuilds((current) => ({ ...(current || {}), ...(response.androidBuilds || {}) }));
    } catch (err) {
      setError(err.message);
    } finally {
      setStatus('idle');
    }
  }

  async function handleCopy(text, label) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedLabel(label);
      window.setTimeout(() => setCopiedLabel(''), 1800);
    } catch {
      setError('Could not copy the link on this device.');
    }
  }

  return (
    <main className="builder-shell">
      <aside className="left-rail">
        <div className="brand-mark">
          <Smartphone size={22} />
          <div>
            <strong>App Studio</strong>
            <span>Live builder</span>
          </div>
        </div>

        <nav className="rail-tabs" aria-label="Builder panels">
          {[
            ['design', Palette, 'Design'],
            ['navigation', Layers3, 'Navigation'],
            ['plugins', Sparkles, 'Plugins'],
            ['export', Download, 'Export']
          ].map(([key, Icon, label]) => (
            <button
              type="button"
              className={selectedPanel === key ? 'selected' : ''}
              onClick={() => {
                setSelectedPanel(key);
                setMobileInspectorOpen(true);
              }}
              key={key}
            >
              <Icon size={18} />
              {label}
            </button>
          ))}
        </nav>

        <Inspector
          selectedPanel={selectedPanel}
          config={config}
          updateConfig={updateConfig}
          updateTheme={updateTheme}
          updateShell={updateShell}
          updatePreviewSetting={updatePreviewSetting}
          addNavigationItem={addNavigationItem}
          updateNavigationItem={updateNavigationItem}
          removeNavigationItem={removeNavigationItem}
          togglePlugin={togglePlugin}
        />
      </aside>

      <section className="builder-main">
        <header className="builder-topbar">
          <div className="url-bar">
            <input
              value={config.url}
              onChange={(event) => updateConfig({ url: event.target.value })}
              placeholder="https://company.com"
            />
            <button type="button" className="secondary small" onClick={handleAiImprove} disabled={status === 'improving'}>
              {status === 'improving' ? <Loader2 className="spin" size={16} /> : <Sparkles size={16} />}
              Improve
            </button>
          </div>

          <div className="top-actions">
            <Segmented
              value={config.previewMode}
              onChange={(previewMode) => updateConfig({ previewMode })}
              options={[
                ['both', 'Both'],
                ['ios', 'iOS'],
                ['android', 'Android']
              ]}
            />
            <button type="button" className="secondary small" onClick={() => writeStoredWorkspace({ config, result, androidBuilds })}>
              <Save size={16} />
              Save
            </button>
            <button type="button" className="primary small" onClick={() => handleExport('apk')} disabled={status === 'exporting'}>
              {status === 'exporting' ? <Loader2 className="spin" size={16} /> : <Download size={16} />}
              Export APK
            </button>
          </div>
        </header>

        {error && <div className="builder-error">{error}</div>}

        <div className="mobile-studio-actions">
          <button type="button" className="secondary small" onClick={() => setMobileInspectorOpen((value) => !value)}>
            <Palette size={16} />
            Edit App
          </button>
          <button type="button" className="secondary small" onClick={() => setMobileProductionOpen((value) => !value)}>
            <Store size={16} />
            Production
          </button>
        </div>

        <section className="canvas-area">
          {(config.previewMode === 'both' || config.previewMode === 'ios') && (
            <DevicePreview
              platform="ios"
              config={config}
              canPreview={canPreview}
              hasNativeBlueprint={Boolean(nativeBlueprint)}
              previewModel={sharedPreviewModel}
              activeRoute={activePreviewRoute}
              activePreviewItem={activePreviewItem}
              onSelectRoute={handlePreviewAction}
            />
          )}
          {(config.previewMode === 'both' || config.previewMode === 'android') && (
            <DevicePreview
              platform="android"
              config={config}
              canPreview={canPreview}
              hasNativeBlueprint={Boolean(nativeBlueprint)}
              previewModel={sharedPreviewModel}
              activeRoute={activePreviewRoute}
              activePreviewItem={activePreviewItem}
              onSelectRoute={handlePreviewAction}
            />
          )}
        </section>
      </section>

      <aside className={mobileProductionOpen ? 'right-panel mobile-open' : 'right-panel'}>
        <div className="panel-block">
          <span className="panel-label">Build System</span>
          <strong>{buildSystem?.activeLabel || 'Checking worker'}</strong>
          <p>{buildSystem?.activeProvider === 'local-gradle' ? 'Dedicated Android worker is active.' : 'Fallback builder may be used.'}</p>
        </div>

        <div className="panel-block">
          <span className="panel-label">Simulation</span>
          <Segmented
            value={config.network}
            onChange={(network) => updateConfig({ network })}
            options={[
              ['online', 'Online'],
              ['slow', 'Slow'],
              ['offline', 'Offline']
            ]}
          />
        </div>

        {result?.preview?.conversionProfile && (
          <div className="panel-block">
            <span className="panel-label">AI Strategy</span>
            <strong>{formatConversionMode(result.preview.conversionProfile.conversionMode)}</strong>
            <p>{result.preview.conversionProfile.summary}</p>
          </div>
        )}

        <BuildSummary
          result={result}
          androidBuilds={androidBuilds}
          copiedLabel={copiedLabel}
          onRetry={handleRetryBuild}
          onCopy={handleCopy}
        />
      </aside>

      {mobileInspectorOpen && (
        <div className="mobile-sheet" role="dialog" aria-label="App editor">
          <div className="mobile-sheet-head">
            <strong>Customize App</strong>
            <button type="button" className="icon-button" onClick={() => setMobileInspectorOpen(false)}>x</button>
          </div>
          <nav className="rail-tabs compact" aria-label="Mobile builder panels">
            {[
              ['design', Palette, 'Design'],
              ['navigation', Layers3, 'Nav'],
              ['plugins', Sparkles, 'Plugins'],
              ['export', Download, 'Export']
            ].map(([key, Icon, label]) => (
              <button
                type="button"
                className={selectedPanel === key ? 'selected' : ''}
                onClick={() => setSelectedPanel(key)}
                key={key}
              >
                <Icon size={16} />
                {label}
              </button>
            ))}
          </nav>
          <Inspector
            selectedPanel={selectedPanel}
            config={config}
            updateConfig={updateConfig}
            updateTheme={updateTheme}
            updateShell={updateShell}
            updatePreviewSetting={updatePreviewSetting}
            addNavigationItem={addNavigationItem}
            updateNavigationItem={updateNavigationItem}
            removeNavigationItem={removeNavigationItem}
            togglePlugin={togglePlugin}
          />
        </div>
      )}
    </main>
  );
}

function Inspector({
  selectedPanel,
  config,
  updateConfig,
  updateTheme,
  updateShell,
  updatePreviewSetting,
  addNavigationItem,
  updateNavigationItem,
  removeNavigationItem,
  togglePlugin
}) {
  if (selectedPanel === 'navigation') {
    return (
      <div className="inspector">
        <PanelTitle title="Navigation" subtitle="Build app-level tabs and shortcuts." />
        <button type="button" className="secondary full" onClick={addNavigationItem}>
          <Plus size={16} />
          Add item
        </button>
        <div className="nav-editor">
          {config.navigation.map((item) => (
            <div className="nav-item-editor" key={item.id}>
              <input value={item.label} onChange={(event) => updateNavigationItem(item.id, { label: event.target.value })} />
              <input value={item.href} onChange={(event) => updateNavigationItem(item.id, { href: event.target.value })} placeholder={config.url} />
              <button type="button" className="icon-button" onClick={() => removeNavigationItem(item.id)} aria-label="Remove navigation item">
                <Trash2 size={16} />
              </button>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (selectedPanel === 'plugins') {
    return (
      <div className="inspector">
        <PanelTitle title="Plugins" subtitle="Install features into the app shell." />
        <div className="plugin-grid">
          {Object.entries(pluginMeta).map(([key, plugin]) => {
            const Icon = plugin.icon;
            return (
              <button
                type="button"
                className={config.plugins[key] ? 'plugin-card enabled' : 'plugin-card'}
                onClick={() => togglePlugin(key)}
                key={key}
              >
                <Icon size={18} />
                <span>{plugin.label}</span>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  if (selectedPanel === 'export') {
    return (
      <div className="inspector">
        <PanelTitle title="Export" subtitle="Android now, iOS project pipeline next." />
        <div className="export-stack">
          <div className="export-row"><Smartphone size={18} /> Android APK/AAB</div>
          <div className="export-row muted"><Apple size={18} /> iOS export-ready project</div>
          <div className="export-row muted"><Store size={18} /> Store checklist</div>
        </div>
      </div>
    );
  }

  return (
    <div className="inspector">
      <PanelTitle title="Design" subtitle="Edits update the device previews instantly." />
      <label>App name</label>
      <input value={config.appName} onChange={(event) => updateConfig({ appName: event.target.value })} />

      <label>Shell mode</label>
      <Segmented
        value={config.shell.mode}
        onChange={(mode) => updateShell('mode', mode)}
        options={[
          ['hybrid', 'Hybrid'],
          ['native-first', 'Native'],
          ['webview', 'Fallback']
        ]}
      />

      <label>Header</label>
      <Segmented
        value={config.shell.header}
        onChange={(header) => updateShell('header', header)}
        options={[
          ['branded', 'Brand'],
          ['compact', 'Compact'],
          ['none', 'None']
        ]}
      />

      <label>Colors</label>
      <div className="color-grid">
        {Object.entries(config.theme).map(([key, value]) => (
          <div className="color-row" key={key}>
            <span>{key}</span>
            <input type="color" value={value} onChange={(event) => updateTheme(key, event.target.value)} />
          </div>
        ))}
      </div>

      <label className="toggle-row">
        <span>Bottom navigation</span>
        <input type="checkbox" checked={config.shell.bottomNav} onChange={(event) => updateShell('bottomNav', event.target.checked)} />
      </label>

      <label className="toggle-row">
        <span>Platform differences</span>
        <input
          type="checkbox"
          checked={Boolean(config.preview?.platformDifferences)}
          onChange={(event) => updatePreviewSetting('platformDifferences', event.target.checked)}
        />
      </label>
    </div>
  );
}

function DevicePreview({ platform, config, canPreview, hasNativeBlueprint, previewModel, activeRoute, activePreviewItem, onSelectRoute }) {
  const shellMode = config.shell.mode || 'hybrid';
  const showFallbackWeb = shellMode === 'webview' || (!hasNativeBlueprint && shellMode === 'hybrid');
  const showNativeSurface = !showFallbackWeb && (shellMode === 'native-first' || hasNativeBlueprint);
  const visibleNav = previewModel.navigation.slice(0, 4);
  const isWebSurface = config.network !== 'offline' && showFallbackWeb;
  const showNativeHeader = !isWebSurface && config.shell.header !== 'none' && !previewModel?.platformAdapter;
  const platformDifferences = Boolean(config.preview?.platformDifferences);
  const previewStyleVars = getPreviewStyleVars(config);

  return (
    <div
      className="device-card"
      data-platform={platform}
      data-platform-differences={platformDifferences ? 'true' : 'false'}
      style={previewStyleVars}
    >
      <div className="device-head">
        {platform === 'ios' ? <Apple size={18} /> : <Smartphone size={18} />}
        <strong>{platform === 'ios' ? 'iOS Preview' : 'Android Preview'}</strong>
      </div>
      <div className={isWebSurface ? 'phone-frame web-surface-frame' : 'phone-frame'}>
        <div className="phone-camera" aria-hidden="true" />
        <div className="phone-speaker" aria-hidden="true" />
        <div className="phone-button phone-button-volume" aria-hidden="true" />
        <div className="phone-button phone-button-power" aria-hidden="true" />
        <PreviewRenderer
          platform={platform}
          config={config}
          canPreview={canPreview}
          isWebSurface={isWebSurface}
          showNativeHeader={showNativeHeader}
          showNativeSurface={showNativeSurface}
          previewModel={previewModel}
          activeRoute={activeRoute}
          activePreviewItem={activePreviewItem}
          visibleNav={visibleNav}
          onSelectRoute={onSelectRoute}
        />
      </div>
    </div>
  );
}

function PreviewRenderer({
  platform,
  config,
  canPreview,
  isWebSurface,
  showNativeHeader,
  showNativeSurface,
  previewModel,
  activeRoute,
  activePreviewItem,
  visibleNav,
  onSelectRoute
}) {
  return (
    <div className="phone-screen">
      <PreviewStatusBar platform={platform} config={config} />
      {showNativeHeader && (
        <div className={config.shell.header === 'branded' ? 'app-header branded' : 'app-header'}>
          <div className="app-icon" style={{ background: config.theme.primary }}>{config.appName.charAt(0).toUpperCase()}</div>
          <div>
            <strong>{config.appName || 'App'}</strong>
            <span>{safeHost(config.url)}</span>
          </div>
        </div>
      )}
      <div className="phone-content" style={{ background: config.theme.background, color: config.theme.text }}>
        {config.network === 'offline' ? (
          <OfflineState config={config} />
        ) : isWebSurface ? (
          <WebPreview url={config.url} config={config} canPreview={canPreview} />
        ) : showNativeSurface ? (
          <NativeBlueprintPreview
            config={config}
            previewModel={previewModel}
            activeRoute={activeRoute}
            activePreviewItem={activePreviewItem}
            onSelectRoute={onSelectRoute}
          />
        ) : (
          <NativeBlueprintPreview
            config={config}
            previewModel={previewModel}
            activeRoute={activeRoute}
            activePreviewItem={activePreviewItem}
            onSelectRoute={onSelectRoute}
          />
        )}
      </div>
      {!isWebSurface && config.shell.bottomNav && (
        <div className="bottom-nav">
          {visibleNav.map((item) => (
            <button
              type="button"
              className={activeRoute === item.route ? 'bottom-nav-button selected' : 'bottom-nav-button'}
              onClick={() => onSelectRoute(item.route, null)}
              key={item.route || item.label}
            >
              {item.name || item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function PreviewStatusBar({ platform, config }) {
  const platformDifferences = Boolean(config.preview?.platformDifferences);
  const networkLabel = config.network === 'offline' ? 'Offline' : config.network === 'slow' ? '3G' : '5G';

  if (platformDifferences && platform === 'android') {
    return (
      <div className="phone-status preview-status android-status" aria-hidden="true">
        <span>9:41</span>
        <span className="android-status-icons">
          <span className="signal-bars"><i /><i /><i /></span>
          <span className="wifi-icon" />
          <span className="battery-icon" />
        </span>
      </div>
    );
  }

  return (
    <div className="phone-status preview-status" aria-hidden="true">
      <span>9:41</span>
      <span>{platformDifferences ? `${platform === 'ios' ? 'iOS' : 'Android'} ${networkLabel}` : networkLabel}</span>
    </div>
  );
}

function NativeBlueprintPreview({ config, previewModel, activeRoute, activePreviewItem, onSelectRoute }) {
  const currentScreen = previewModel.screens.find((screen) => screen.route === activeRoute) || previewModel.screens[0];
  const blocks = currentScreen?.components || [];
  const unsupported = previewModel.unsupportedPages || [];
  const appLabel = shortAppName(previewModel.platformAdapter?.brandName || getDisplayAppName(config.appName, config.url));
  const primaryActionLabel = getPrimaryActionLabel(previewModel.category);

  return (
    <div className="native-preview">
      <section className="native-hero blueprint-hero" style={{ borderColor: config.theme.primary, background: `linear-gradient(160deg, ${withAlpha(config.theme.primary, 0.12)}, #ffffff 65%)` }}>
        <span className="preview-eyebrow">{safeHost(config.url)}</span>
        <h3>{appLabel}</h3>
        <p>{currentScreen?.summary || 'Generated native screens are rendered from the website schema.'}</p>
        <div className="blueprint-button-row">
          <button type="button" style={{ background: config.theme.primary }} onClick={() => onSelectRoute(previewModel.initialRoute)}>
            {primaryActionLabel}
          </button>
          <button type="button" className="secondary-action" onClick={() => onSelectRoute(previewModel.secondaryRoute)}>
            Explore
          </button>
        </div>
      </section>

      <div className="preview-tab-strip">
        {previewModel.navigation.slice(0, 4).map((item) => (
          <button
            type="button"
            key={item.route}
            className={item.route === currentScreen?.route ? 'preview-tab-chip selected' : 'preview-tab-chip'}
            onClick={() => onSelectRoute(item.route)}
          >
            {item.name}
          </button>
        ))}
      </div>

      {activePreviewItem?.title && (
        <section className="preview-spotlight" style={{ borderColor: withAlpha(config.theme.primary, 0.18) }}>
          {activePreviewItem.image ? <img src={activePreviewItem.image} alt={activePreviewItem.title} /> : <div className="preview-spotlight-art" />}
          <div>
            <span className="preview-eyebrow">{currentScreen?.title || appLabel}</span>
            <strong>{activePreviewItem.title}</strong>
            <p>{activePreviewItem.subtitle || activePreviewItem.description || currentScreen?.summary}</p>
          </div>
        </section>
      )}

      {blocks.map((block) => (
        <BlueprintBlock key={block.id} block={block} theme={config.theme} onSelectRoute={onSelectRoute} />
      ))}

      {unsupported.length > 0 && currentScreen?.route === previewModel.initialRoute && (
        <div className="unsupported-panel">
          <strong>Smart fallback</strong>
          <span>{unsupported[0].title}</span>
          <p>{unsupported[0].reason}</p>
        </div>
      )}
    </div>
  );
}

function BlueprintBlock({ block, theme, onSelectRoute }) {
  const sectionStyle = semanticSectionStyle(block, theme);
  if (block.nativeType === 'hero' || block.nativeType === 'hero-banner') {
    return (
      <section className="native-hero blueprint-section promo-hero semantic-surface" style={sectionStyle}>
        <span className="preview-eyebrow">{block.label || 'Featured'}</span>
        <h3>{block.title || block.label || 'Hero'}</h3>
        {block.text && <p>{block.text}</p>}
        {block.image && <img className="semantic-hero-image" src={block.image} alt={block.title || block.label || 'Hero'} />}
        {block.items?.length ? (
          <div className="blueprint-button-row">
            {block.items.slice(0, 2).map((item) => (
              <button type="button" key={item.title} style={{ background: theme.primary }} onClick={() => onSelectRoute?.(item.route || item.href || '', item)}>
                {item.title}
              </button>
            ))}
          </div>
        ) : null}
      </section>
    );
  }

  if (block.nativeType === 'brand-header') {
    return (
      <section className="brand-header-preview semantic-surface" style={sectionStyle}>
        <div className="brand-header-main">
          {block.image ? <img className="brand-header-logo" src={block.image} alt={block.label || 'Brand'} /> : <div className="brand-header-monogram" style={{ background: theme.primary }}>{String(block.label || 'B').charAt(0)}</div>}
          <div>
            <strong>{block.label || 'Brand'}</strong>
            {block.text && <span>{block.text}</span>}
          </div>
        </div>
        {!!block.items?.length && (
          <div className="preview-chip-row brand-header-nav">
            {block.items.slice(0, 4).map((item) => (
              <button type="button" className="preview-chip interactive-card" key={item.title} onClick={() => onSelectRoute?.(item.route || item.href || '', item)}>
                <strong>{item.title}</strong>
              </button>
            ))}
          </div>
        )}
      </section>
    );
  }

  if (block.nativeType === 'form') {
    return (
      <section className="preview-form-card">
        <strong>{block.label || 'Form'}</strong>
        {block.fields?.slice(0, 3).map((field) => (
          <label key={field.name}>
            <span>{field.label}</span>
            <input placeholder={field.placeholder || field.label} type={field.type === 'password' ? 'password' : 'text'} />
          </label>
        ))}
        <button type="button" className="preview-submit" style={{ background: theme.primary }}>Continue</button>
      </section>
    );
  }

  if (['card-grid', 'button-group', 'nav-bar', 'category-strip', 'promo-section', 'feature-grid', 'product-carousel'].includes(block.nativeType)) {
    const isChipRow = ['button-group', 'nav-bar', 'category-strip'].includes(block.nativeType);
    return (
      <section className={block.nativeType === 'promo-section' ? 'promo-preview-card semantic-surface' : undefined} style={block.nativeType === 'promo-section' ? sectionStyle : undefined}>
        {block.label && block.label !== 'Navigation' && <strong className="preview-section-title">{block.label}</strong>}
        <div className={isChipRow ? 'preview-chip-row' : 'preview-actions app-card-grid'}>
          {block.items?.slice(0, 4).map((item) => (
            <button
              type="button"
              className={isChipRow ? 'preview-chip interactive-card' : 'preview-action interactive-card'}
              key={item.title}
              onClick={() => onSelectRoute?.(item.route || item.href || '', item)}
            >
              {!isChipRow && (item.image ? <img className="preview-card-image" src={item.image} alt={item.title} /> : <div className="preview-card-media" />)}
              <strong>{item.title}</strong>
              <span>{item.subtitle || item.badge || safePath(item.href || '')}</span>
            </button>
          ))}
        </div>
      </section>
    );
  }

  if (block.nativeType === 'list') {
    return (
      <section className="list-preview-card semantic-surface" style={sectionStyle}>
        {block.label && <strong className="preview-section-title">{block.label}</strong>}
        {block.items?.slice(0, 4).map((item) => (
          <button type="button" className="list-preview-row interactive-row" key={item.title} onClick={() => onSelectRoute?.(item.route || item.href || '', item)}>
            <div>
              <strong>{item.title}</strong>
              {item.subtitle && <span>{item.subtitle}</span>}
            </div>
            <small style={{ color: theme.primary }}>Open</small>
          </button>
        ))}
      </section>
    );
  }

  if (block.nativeType === 'full-width-image-section' || block.nativeType === 'media-strip') {
    return (
      <section className="full-width-media-preview semantic-surface" style={sectionStyle}>
        {block.label && <strong className="preview-section-title">{block.label}</strong>}
        {block.items?.[0]?.image ? <img className="full-width-media-image" src={block.items[0].image} alt={block.items[0].title || block.label || 'Section image'} /> : null}
        {block.items?.[0]?.title ? <p>{block.items[0].title}</p> : block.text ? <p>{block.text}</p> : null}
      </section>
    );
  }

  if (block.nativeType === 'search-bar') {
    return (
      <section className="preview-form-card compact">
        <strong>{block.label || 'Search'}</strong>
        <label>
          <span>Keyword</span>
          <input placeholder={block.placeholder || 'Search here'} />
        </label>
      </section>
    );
  }

  return (
    <section className="info-preview-card semantic-surface" style={sectionStyle}>
      <strong>{block.label || 'Overview'}</strong>
      {block.text && <p>{block.text}</p>}
    </section>
  );
}

function buildPreviewModel({ config, nativeApp }) {
  const platformAdapter = nativeApp?.platformAdapter || null;
  const category = normalizePreviewCategory(nativeApp?.category, config.url);
  const meaningfulScreens = (nativeApp?.screens || []).filter((screen) => Array.isArray(screen?.components) && screen.components.length > 0);
  if (!meaningfulScreens.length && platformAdapter?.platform === 'shopify' && category === 'ecommerce') {
    return buildShopifyPreviewModel({ config, nativeApp, platformAdapter });
  }
  const navigation = buildPreviewNavigation({ config, nativeApp, category });
  const generatedScreens = createGeneratedScreens({ config, nativeApp, navigation, category });
  const screens = navigation.map((item, index) => {
    const mapped = meaningfulScreens.find((screen) => screen.route === item.route) || meaningfulScreens[index];
    if (mapped && mapped.components?.length) {
      return prepareScreenForPreview({
        ...mapped,
        route: item.route,
        title: mapped.title || item.name,
        summary: mapped.summary || generatedScreens[index]?.summary || `${item.name} screen`
      }, category, config.url);
    }
    return generatedScreens[index];
  });

  return {
    category,
    platformAdapter,
    navigation,
    screens,
    unsupportedPages: nativeApp?.unsupportedPages || [],
    initialRoute: screens[0]?.route || navigation[0]?.route || 'Home',
    secondaryRoute: screens[1]?.route || screens[0]?.route || 'Home',
    featuredItem: findFeaturedPreviewItem(screens[0])
  };
}

function buildShopifyPreviewModel({ config, nativeApp, platformAdapter }) {
  const navigation = hasCustomUserNavigation(config)
    ? config.navigation
        .map((item, index) => ({
          name: shortAppName(item.label || `Tab ${index + 1}`),
          route: normalizeRouteValue(item.href || item.label || `tab-${index + 1}`)
        }))
        .filter((item) => item.name && item.route)
    : [
        { name: 'Home', route: 'home' },
        { name: 'Shop', route: 'shop' },
        { name: 'Saved', route: 'saved' },
        { name: 'Cart', route: 'cart' }
      ];
  const hero = platformAdapter.entrypoints?.hero || {};
  const featuredProducts = normalizePreviewItems(platformAdapter.entrypoints?.featuredProducts || []).slice(0, 8);
  const collections = normalizePreviewItems(platformAdapter.entrypoints?.collections || []).slice(0, 6);
  const quickLinks = normalizePreviewItems(platformAdapter.entrypoints?.quickLinks || []).slice(0, 6);
  const homeTitle = shortAppName(platformAdapter.brandName || getDisplayAppName(config.appName, config.url));

  const screens = navigation.map((item, index) => {
    const route = normalizeRouteValue(item.route);
    if (index === 0 || route === 'home') {
      return {
        id: item.route,
        route: item.route,
        title: item.name,
        summary: hero.subtitle || `Shop ${homeTitle} in a connected native storefront.`,
        components: [
          {
            id: `${item.route}-hero`,
            nativeType: 'hero',
            label: hero.title || homeTitle,
            title: hero.title || homeTitle,
            text: hero.subtitle || `Browse collections, products, and account actions in a cleaner mobile flow.`,
            items: [
              { title: 'Shop now', route: navigation[1]?.route || item.route },
              { title: 'Collections', route: navigation[1]?.route || item.route }
            ]
          },
          {
            id: `${item.route}-collections`,
            nativeType: 'nav-bar',
            label: '',
            items: collections.map((entry) => ({
              ...entry,
              route: navigation[1]?.route || item.route
            }))
          },
          {
            id: `${item.route}-featured`,
            nativeType: 'card-grid',
            label: 'Featured drops',
            items: featuredProducts.map((entry) => ({
              ...entry,
              route: item.route
            }))
          },
          {
            id: `${item.route}-quick`,
            nativeType: 'list',
            label: 'Quick actions',
            items: quickLinks.map((entry) => ({
              ...entry,
              route: resolveCommercePreviewRoute(entry, navigation)
            }))
          }
        ]
      };
    }

    if (/saved|favorite|wishlist/i.test(route)) {
      return {
        id: item.route,
        route: item.route,
        title: item.name,
        summary: 'Saved products and recently viewed picks live here.',
        components: [
          {
            id: `${item.route}-info`,
            nativeType: 'info-block',
            label: 'Saved picks',
            text: 'Turn wishlist and recently viewed products into a proper native flow backed by store data.'
          },
          {
            id: `${item.route}-products`,
            nativeType: 'card-grid',
            label: 'Recommended again',
            items: featuredProducts.slice(0, 4).map((entry) => ({
              ...entry,
              route: item.route
            }))
          }
        ]
      };
    }

    if (/cart|bag|checkout/i.test(route)) {
      return {
        id: item.route,
        route: item.route,
        title: item.name,
        summary: 'Cart and checkout stay connected to the live store session.',
        components: [
          {
            id: `${item.route}-info`,
            nativeType: 'info-block',
            label: 'Cart and checkout',
            text: 'Customers browse natively, then continue into the secure store cart and payment flow only when needed.'
          },
          {
            id: `${item.route}-actions`,
            nativeType: 'list',
            label: 'Store actions',
            items: [
              { title: 'Open cart', subtitle: safePath(platformAdapter.routeMap?.cart || ''), route: item.route, href: platformAdapter.routeMap?.cart },
              { title: 'Account login', subtitle: safePath(platformAdapter.routeMap?.account || ''), route: navigation[3]?.route || item.route, href: platformAdapter.routeMap?.account },
              { title: 'Checkout', subtitle: safePath(platformAdapter.routeMap?.checkout || ''), route: item.route, href: platformAdapter.routeMap?.checkout }
            ]
          }
        ]
      };
    }

    return {
      id: item.route,
      route: item.route,
      title: item.name,
      summary: 'A native shopping feed driven by store collections and products.',
      components: [
        {
          id: `${item.route}-search`,
          nativeType: 'search-bar',
          label: 'Search',
          placeholder: `Search ${homeTitle}`
        },
        {
          id: `${item.route}-shop-grid`,
          nativeType: 'card-grid',
          label: 'Shop all',
          items: featuredProducts.map((entry) => ({
            ...entry,
            route: item.route
          }))
        }
      ]
    };
  });

  return {
    category: 'ecommerce',
    platformAdapter,
    navigation,
    screens,
    unsupportedPages: nativeApp?.unsupportedPages || [],
    initialRoute: screens[0]?.route || navigation[0]?.route || 'home',
    secondaryRoute: screens[1]?.route || screens[0]?.route || 'home',
    featuredItem: featuredProducts[0] || collections[0] || quickLinks[0] || findFeaturedPreviewItem(screens[0])
  };
}

function buildPreviewNavigation({ config, nativeApp, category }) {
  const provided = (nativeApp?.navigation || [])
    .slice(0, 4)
    .map((item, index) => ({
      name: shortAppName(item.name || item.label || `Tab ${index + 1}`),
      route: normalizeRouteValue(item.route || item.href || item.name || `tab-${index + 1}`)
    }))
    .filter((item) => item.name && item.route);

  if (provided.length) return provided;

  const templates = {
    entertainment: ['Home', 'Discover', 'Watchlist', 'Profile'],
    ecommerce: ['Home', 'Shop', 'Saved', 'Cart'],
    blog: ['Home', 'Topics', 'Saved', 'Profile'],
    dashboard: ['Home', 'Tasks', 'Updates', 'Account'],
    generic: ['Home', 'Explore', 'Saved', 'Profile']
  };

  const labels = templates[category] || templates.generic;
  return labels.map((name) => ({ name, route: normalizeRouteValue(name) }));
}

function createGeneratedScreens({ config, nativeApp, navigation, category }) {
  const host = safeHost(config.url);
  const brand = getDisplayAppName(config.appName, config.url);
  const unsupported = nativeApp?.unsupportedPages || [];
  const quickLinks = unsupported.slice(0, 4).map((page) => ({
    title: shortAppName(page.title),
    subtitle: page.reason
  }));
  const sectionCards = buildSectionCards({ navigation, category, host });

  return navigation.map((item, index) => ({
    id: item.route,
    route: item.route,
    title: item.name,
    kind: category,
    summary: generatedSummary(category, item.name, brand),
    components: buildGeneratedBlocks({
      item,
      index,
      category,
      brand,
      host,
      quickLinks,
      sectionCards
    })
  }));
}

function prepareScreenForPreview(screen, category, url) {
  return {
    ...screen,
    components: normalizePreviewComponents(screen.components, screen, url, category)
  };
}

function normalizePreviewComponents(components = [], screen, url, category) {
  const normalized = (components || []).map((component) => ({
    ...component,
    title: component.title || component.label || screen.title,
    items: normalizePreviewItems(component.items || []).map((item) => ({
      ...item,
      route: item.route || resolvePreviewRouteHint(item, screen, category),
      subtitle: item.subtitle || item.badge || null
    }))
  }));
  if (normalized.length) return normalized;
  return [{
    id: `${screen.id}-hero`,
    nativeType: 'hero-banner',
    label: getDisplayAppName(screen.title, url),
    title: screen.title,
    text: screen.summary,
    items: [{ title: getPrimaryActionLabel(category), route: screen.route }]
  }];
}

function normalizePreviewItems(items) {
  return (items || [])
    .map((item) => ({
      title: String(item?.title || '').replace(/\s+/g, ' ').trim(),
      subtitle: item?.subtitle || item?.badge || null,
      description: item?.description || null,
      image: item?.image || null,
      href: item?.href || null,
      route: item?.route || null,
      badge: item?.badge || null
    }))
    .filter((item) => item.title);
}

function resolvePreviewRouteHint(item, screen, category) {
  const haystack = `${item?.href || ''} ${item?.title || ''}`.toLowerCase();
  if (/cart|checkout/.test(haystack)) return 'cart';
  if (/collection|category|shop|product/.test(haystack) && category === 'ecommerce') return screen.route;
  return screen.route;
}

function semanticSectionStyle(block, theme) {
  const tokens = block?.styleTokens || {};
  const colors = tokens.colors || {};
  const spacing = tokens.spacing || {};
  const typography = tokens.typography || {};
  const layout = tokens.layout || {};
  return {
    borderColor: withAlpha(theme.primary, 0.16),
    background: colors.gradient || colors.background || `linear-gradient(180deg, ${withAlpha(theme.primary, 0.06)}, #ffffff 72%)`,
    color: colors.text || theme.text,
    padding: `${spacing.paddingY || '16px'} ${spacing.paddingX || '16px'}`,
    gap: spacing.gap || '12px',
    textAlign: typography.align === 'center' ? 'center' : undefined,
    ['--semantic-image-fit']: layout.imageFit || 'cover'
  };
}

function findFeaturedPreviewItem(screen) {
  const blocks = screen?.components || [];
  const preferred = ['hero-banner', 'product-carousel', 'feature-grid', 'category-strip', 'full-width-image-section', 'media-strip', 'list', 'nav-bar', 'button-group', 'hero', 'brand-header'];
  for (const type of preferred) {
    const block = blocks.find((component) => component.nativeType === type && Array.isArray(component.items) && component.items.length);
    if (block?.items?.length) {
      const imageFirst = block.items.find((item) => item?.image);
      return imageFirst || block.items[0];
    }
  }
  return null;
}

function resolvePreviewRoute(previewModel, target) {
  const raw = String(target || '').trim();
  if (!raw) return '';
  const normalized = normalizeRouteValue(raw);
  const direct = previewModel.screens.find((screen) => normalizeRouteValue(screen.route) === normalized);
  if (direct) return direct.route;

  const fallback = previewModel.screens.find((screen) => {
    const aliases = [screen.route, screen.title, screen.sourcePageId];
    return aliases.some((alias) => {
      const candidate = normalizeRouteValue(alias);
      return candidate && normalized.includes(candidate);
    });
  });
  return fallback?.route || '';
}

function resolveCommercePreviewRoute(item, navigation) {
  const href = String(item?.href || '').toLowerCase();
  if (/\/cart(\/|$)/.test(href)) return navigation.find((entry) => /cart/i.test(entry.route))?.route || 'cart';
  if (/\/account/.test(href)) return navigation.find((entry) => /saved|profile|account/i.test(entry.route))?.route || navigation[2]?.route || 'saved';
  if (/\/collections?(\/|$)/.test(href)) return navigation.find((entry) => /shop|browse/i.test(entry.route))?.route || navigation[1]?.route || 'shop';
  return navigation[0]?.route || 'home';
}

function buildGeneratedBlocks({ item, index, category, brand, host, quickLinks, sectionCards }) {
  if (index === 0) {
    const homeTitle = category === 'ecommerce' ? `Shop ${brand}` : category === 'entertainment' ? `Discover ${brand}` : brand;
    return [
      {
        id: `${item.route}-search`,
        nativeType: 'search-bar',
        label: 'Search',
        placeholder: category === 'entertainment' ? `Search ${brand} titles` : `Search ${brand}`
      },
      {
        id: `${item.route}-hero`,
        nativeType: 'hero',
        label: homeTitle,
        title: homeTitle,
        text: generatedHeroCopy(category, host),
        items: [
          { title: getPrimaryActionLabel(category) },
          { title: 'Collections' }
        ]
      },
      {
        id: `${item.route}-actions`,
        nativeType: 'nav-bar',
        label: '',
        items: sectionCards.slice(0, 4)
      },
      {
        id: `${item.route}-highlights`,
        nativeType: 'card-grid',
        label: category === 'entertainment' ? 'Popular now' : category === 'ecommerce' ? 'Featured collections' : 'Highlights',
        items: sectionCards.slice(0, 4)
      },
      {
        id: `${item.route}-status`,
        nativeType: 'list',
        label: category === 'ecommerce' ? 'Recommended for you' : 'Quick picks',
        items: quickLinks.length
          ? quickLinks
          : [
              { title: 'New arrivals', subtitle: generatedSubtitle(category, 0, host) },
              { title: 'Trending', subtitle: generatedSubtitle(category, 1, host) },
              { title: 'Saved for later', subtitle: generatedSubtitle(category, 2, host) }
            ]
      }
    ];
  }

  return [
    {
      id: `${item.route}-overview`,
      nativeType: 'hero',
      label: item.name,
      title: item.name,
      text: generatedSubtitle(category, index, host),
      items: [
        { title: `Open ${item.name}` },
        { title: 'View all' }
      ]
    },
    {
      id: `${item.route}-content`,
      nativeType: 'card-grid',
      label: `${item.name}`,
      items: sectionCards.map((card, cardIndex) => ({
        title: cardIndex === 0 ? item.name : `${item.name} ${cardIndex + 1}`,
        subtitle: card.subtitle
      }))
    }
  ];
}

function buildSectionCards({ navigation, category, host }) {
  if (category === 'ecommerce') {
    return [
      { title: 'New Arrivals', subtitle: 'Fresh drops and latest collections' },
      { title: 'Best Sellers', subtitle: 'Most popular products this week' },
      { title: 'Men', subtitle: 'Streetwear, compression, and essentials' },
      { title: 'Women', subtitle: 'Training sets and performance picks' }
    ];
  }

  if (category === 'entertainment') {
    return [
      { title: 'Top Rated', subtitle: 'Critic favorites and audience picks' },
      { title: 'In Theaters', subtitle: 'Now showing and coming soon' },
      { title: 'Watchlist', subtitle: 'Save titles and revisit later' },
      { title: 'Celebs', subtitle: 'People, cast, and creator pages' }
    ];
  }

  return navigation.map((item, index) => ({
    title: item.name,
    subtitle: generatedSubtitle(category, index, host)
  }));
}

function generatedHeroCopy(category, host) {
  if (category === 'ecommerce') return 'A faster storefront with collections, categories, and saved products in one native flow.';
  if (category === 'entertainment') return 'Browse titles, discover people, and keep your favorites in a cleaner native experience.';
  if (category === 'blog') return 'Read stories, save topics, and move through content with a calmer app layout.';
  if (category === 'dashboard') return 'Stay on top of tasks, notices, and account actions with a more focused mobile surface.';
  return `Explore content from ${host || 'the source site'} in a cleaner native app flow.`;
}

function getPrimaryActionLabel(category) {
  if (category === 'ecommerce') return 'Shop now';
  if (category === 'entertainment') return 'Start exploring';
  if (category === 'blog') return 'Read now';
  if (category === 'dashboard') return 'Open dashboard';
  return 'Open app';
}

function getDisplayAppName(appName, url) {
  const trimmed = String(appName || '').trim();
  if (trimmed && trimmed.toLowerCase() !== 'my app') return shortAppName(trimmed);
  const host = safeHost(url).split('.')[0];
  return shortAppName(host || 'App');
}

function withAlpha(hex, alpha) {
  const normalized = String(hex || '').trim();
  if (!/^#([0-9a-f]{6})$/i.test(normalized)) return `rgba(37, 99, 235, ${alpha})`;
  const value = normalized.slice(1);
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function normalizePreviewCategory(category, url) {
  const host = safeHost(url);
  if (host.includes('imdb')) return 'entertainment';
  if (['ecommerce', 'blog', 'dashboard'].includes(category)) return category;
  return 'generic';
}

function normalizeRouteValue(value) {
  return String(value || 'home').replace(/[^a-z0-9]+/gi, '').trim() || 'home';
}

function generatedSummary(category, screenName, brand) {
  if (category === 'entertainment') return `${screenName} for browsing titles, people, and saved picks in ${brand}.`;
  if (category === 'ecommerce') return `${screenName} for shopping flows, saved products, and account actions.`;
  if (category === 'blog') return `${screenName} for reading, discovering topics, and saving stories.`;
  if (category === 'dashboard') return `${screenName} for tasks, updates, and account tools.`;
  return `${screenName} for a cleaner native app flow around ${brand}.`;
}

function generatedSubtitle(category, index, host) {
  if (category === 'entertainment') {
    return ['Trending titles, trailers, and cast discovery.', 'Explore categories and popular releases.', 'Keep a watchlist and revisit picks.', 'Manage your profile and app settings.'][index] || 'Explore entertainment content.';
  }
  if (category === 'ecommerce') {
    return ['Featured collections and offers.', 'Browse categories and curated products.', 'Review saved products and preferences.', 'Manage cart, checkout, and support.'][index] || 'Shopping flow.';
  }
  if (category === 'blog') {
    return ['Fresh stories and editor picks.', 'Explore topics and sections.', 'Saved reads and reminders.', 'Profile, notifications, and preferences.'][index] || 'Content flow.';
  }
  if (category === 'dashboard') {
    return ['Overview of your account and activity.', 'Tasks and important actions.', 'Recent updates and notices.', 'Profile and support settings.'][index] || 'Dashboard flow.';
  }
  return ['Main app overview and key actions.', `Explore content from ${host || 'the source site'}.`, 'Saved items and quick return points.', 'Profile settings and support.'][index] || 'Generated app section.';
}

function WebPreview({ url, config, canPreview }) {
  const directPreview = shouldUseDirectPreview(url);
  const previewUrl = getPreviewUrl(url);
  const [frameState, setFrameState] = useState('loading');
  const skipLiveFallback = shouldSkipLiveFallbackPreview(url);

  useEffect(() => {
    setFrameState(skipLiveFallback ? 'timeout' : 'loading');
    if (skipLiveFallback || !canPreview) return undefined;

    const timer = window.setTimeout(() => {
      setFrameState((current) => (current === 'ready' ? current : 'timeout'));
    }, 9000);

    return () => window.clearTimeout(timer);
  }, [canPreview, previewUrl, skipLiveFallback]);

  if (!canPreview) {
    return <div className="empty-preview">Enter a valid URL to start live preview.</div>;
  }

  if (skipLiveFallback) {
    return (
      <div className="preview-message-card">
        <strong>Use native preview for this site</strong>
        <p>
          {safeHost(url)} blocks or overloads embedded fallback preview requests, so the live website frame is disabled here.
          Run <b>Improve</b> and stay in <b>Native</b> or <b>Hybrid</b> for a workable app preview.
        </p>
      </div>
    );
  }

  if (directPreview) {
    return <PortalNativePreview url={url} config={config} />;
  }

  return (
    <div className="web-preview">
      {frameState !== 'ready' && (
        <div className="preview-loading-overlay">
          {frameState === 'timeout' ? (
            <>
              <strong>Live preview is taking too long</strong>
              <p>
                This site is loading too heavily inside the fallback frame. Use <b>Improve</b> and switch to the
                native preview path instead of waiting on the live website shell.
              </p>
            </>
          ) : (
            <>
              <strong>Loading live fallback preview</strong>
              <p>We&apos;re proxying the website into the device frame.</p>
            </>
          )}
        </div>
      )}
      <iframe
        key={previewUrl}
        title="Live website preview"
        src={previewUrl}
        referrerPolicy="no-referrer-when-downgrade"
        onLoad={() => setFrameState('ready')}
      />
    </div>
  );
}

function PortalNativePreview({ url, config }) {
  const cleanUrl = normalizePublicUrl(url);
  const profile = getPortalProfile(cleanUrl, config.appName);
  const primary = config.theme.primary || profile.primary;

  return (
    <div className="portal-preview" style={{ '--portal-primary': primary }}>
      <div className="portal-top">
        <div className="portal-logo">{profile.initials}</div>
        <div>
          <strong>{profile.title}</strong>
          <span>{profile.subtitle}</span>
        </div>
      </div>

      <section className="portal-hero">
        <span className="portal-kicker">{profile.kicker}</span>
        <h3>{profile.heading}</h3>
        <p>{profile.copy}</p>
      </section>

      <form className="portal-form">
        <label>
          <span>{profile.userLabel}</span>
          <input value="" placeholder={profile.userPlaceholder} readOnly />
        </label>
        <label>
          <span>Password</span>
          <input value="" placeholder="Enter password" type="password" readOnly />
        </label>
        <a className="portal-button" href={cleanUrl} target="_blank" rel="noreferrer">
          Continue to Portal
          <ExternalLink size={15} />
        </a>
        <button type="button" className="portal-ghost">Forgot password?</button>
      </form>

      <div className="portal-feature-list">
        {profile.features.map((feature) => (
          <span key={feature}>{feature}</span>
        ))}
      </div>
    </div>
  );
}

function OfflineState({ config }) {
  return (
    <div className="offline-state">
      <WifiOff size={28} />
      <strong>Offline preview</strong>
      <p>{config.plugins.offline ? 'Cached shell and last-known content are enabled.' : 'Enable Offline plugin to improve this state.'}</p>
    </div>
  );
}

function PluginStrip({ plugins }) {
  const active = Object.entries(plugins).filter(([, enabled]) => enabled);
  return (
    <div className="plugin-strip">
      {active.map(([key]) => {
        const Icon = pluginMeta[key]?.icon || Sparkles;
        return (
          <span key={key}><Icon size={14} /> {pluginMeta[key]?.label || key}</span>
        );
      })}
    </div>
  );
}

function BuildSummary({ result, androidBuilds, copiedLabel, onRetry, onCopy }) {
  const apk = androidBuilds?.apk;
  const aab = androidBuilds?.aab;

  return (
    <div className="panel-block">
      <span className="panel-label">Production</span>
      <BuildLine type="apk" build={apk} result={result} copiedLabel={copiedLabel} onRetry={onRetry} onCopy={onCopy} />
      <BuildLine type="aab" build={aab} result={result} copiedLabel={copiedLabel} onRetry={onRetry} onCopy={onCopy} />
    </div>
  );
}

function BuildLine({ type, build, result, copiedLabel, onRetry, onCopy }) {
  const isReady = Boolean(build?.artifactUrl);
  const isActive = liveBuildStatuses.has(normalizeClientBuildStatus(build?.status));
  const label = type === 'apk' ? 'Tester APK' : 'Play Store AAB';

  return (
    <div className="build-line">
      <div>
        <strong>{label}</strong>
        <span>{formatBuildStatus(build?.status)}</span>
      </div>
      {isActive && <Loader2 className="spin" size={16} />}
      {isReady && (
        <a href={build.installUrl} target="_blank" rel="noreferrer" aria-label={`Download ${label}`}>
          <Download size={16} />
        </a>
      )}
      {!isReady && result?.jobId && !isActive && (
        <button type="button" className="icon-button" onClick={() => onRetry(type)} aria-label={`Build ${label}`}>
          <Gauge size={16} />
        </button>
      )}
      {build?.installUrl && (
        <button type="button" className="icon-button" onClick={() => onCopy(build.installUrl, type)} aria-label={`Copy ${label} link`}>
          {copiedLabel === type ? <CheckCircle2 size={16} /> : <Clipboard size={16} />}
        </button>
      )}
    </div>
  );
}

function PanelTitle({ title, subtitle }) {
  return (
    <div className="panel-title">
      <h2>{title}</h2>
      <p>{subtitle}</p>
    </div>
  );
}

function Segmented({ value, onChange, options }) {
  return (
    <div className="segmented-control">
      {options.map(([key, label]) => (
        <button type="button" className={value === key ? 'selected' : ''} onClick={() => onChange(key)} key={key}>
          {label}
        </button>
      ))}
    </div>
  );
}

function toBuilderConfig(config) {
  const hasCustomName = String(config.appName || '').trim() && String(config.appName).trim() !== defaultConfig.appName;
  const hasCustomTheme = JSON.stringify(config.theme) !== JSON.stringify(defaultConfig.theme);
  const navWithoutIds = config.navigation.map(({ id, ...item }) => item);
  const hasCustomNavigation = hasCustomUserNavigation(config);
  return {
    ...(hasCustomName ? { appName: config.appName } : {}),
    ...(hasCustomTheme ? { theme: config.theme } : {}),
    shell: config.shell,
    navigation: hasCustomNavigation ? navWithoutIds : [],
    plugins: config.plugins
  };
}

function hasCustomUserNavigation(config) {
  const navWithoutIds = (config.navigation || []).map(({ id, ...item }) => item);
  const defaultNav = defaultConfig.navigation.map(({ id, ...item }) => item);
  return JSON.stringify(navWithoutIds) !== JSON.stringify(defaultNav);
}

function validateUrl(value) {
  try {
    const parsed = new URL(String(value || '').trim());
    return ['http:', 'https:'].includes(parsed.protocol);
  } catch {
    return false;
  }
}

function safeHost(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

function safePath(url) {
  try {
    const parsed = new URL(url);
    return parsed.pathname === '/' ? parsed.hostname.replace(/^www\./, '') : parsed.pathname;
  } catch {
    return 'Live route';
  }
}

function getPortalProfile(url, fallbackName) {
  const host = safeHost(url);
  const isNiet = host.includes('nietcloud.niet.co.in');

  if (isNiet) {
    return {
      title: 'NIET Portal',
      subtitle: 'nietcloud.niet.co.in',
      initials: 'NIET',
      kicker: 'Student app',
      heading: 'Access your campus portal',
      copy: 'A cleaner app entry point for schedules, assignments, fees, notices, and account actions.',
      userLabel: 'Enrollment / user ID',
      userPlaceholder: 'Enter student ID',
      primary: '#0f5e99',
      features: ['Assignments', 'Fees', 'Schedules']
    };
  }

  const name = shortAppName(fallbackName || host || 'Portal');
  return {
    title: name,
    subtitle: host || 'Secure website',
    initials: name.slice(0, 2).toUpperCase(),
    kicker: 'Secure app',
    heading: `Open ${name}`,
    copy: 'A native-looking entry point that keeps the website available without showing a desktop page as the first screen.',
    userLabel: 'Email or user ID',
    userPlaceholder: 'Enter account',
    primary: '#2563eb',
    features: ['Secure login', 'Quick access', 'Mobile shell']
  };
}

function shortAppName(value) {
  const words = String(value || 'App')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .split(/[^a-z0-9]+/i)
    .filter(Boolean);

  return words.slice(0, 2).join(' ') || 'App';
}

function formatConversionMode(value) {
  if (value === 'native-reconstruction') return 'Native reconstruction';
  if (value === 'native-reconstruction-with-fallback') return 'Native with selective fallback';
  if (value === 'wrapper') return 'Wrapper';
  if (value === 'mobile-adapted-wrapper') return 'Mobile-adapted wrapper';
  if (value === 'hybrid-native-shell') return 'Native-first hybrid';
  return 'Builder mode';
}

function hasActiveBuild(androidBuilds) {
  if (!androidBuilds) return false;
  return ['apk', 'aab'].some((key) => liveBuildStatuses.has(normalizeClientBuildStatus(androidBuilds[key]?.status)));
}

function formatBuildStatus(status) {
  const value = normalizeClientBuildStatus(status);
  if (value === 'idle') return 'Not started';
  if (value === 'queued' || value === 'new' || value === 'pending' || value === 'in-queue') return 'Queued';
  if (value === 'preparing') return 'Preparing';
  if (value === 'submitting') return 'Submitting';
  if (value === 'building' || value === 'in-progress') return 'Building';
  if (value === 'finished' || value === 'completed') return 'Ready';
  if (value === 'failed' || value === 'errored') return 'Failed';
  return value.replace(/-/g, ' ');
}

function normalizeClientBuildStatus(status) {
  return String(status || 'idle').trim().toLowerCase().replace(/_/g, '-');
}

function mergeConfig(base, patch) {
  return {
    ...base,
    ...patch,
    preview: { ...base.preview, ...(patch.preview || {}) },
    theme: { ...base.theme, ...(patch.theme || {}) },
    shell: { ...base.shell, ...(patch.shell || {}) },
    plugins: { ...base.plugins, ...(patch.plugins || {}) },
    navigation: patch.navigation || base.navigation
  };
}

function readStoredWorkspace() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeStoredWorkspace(value) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
  } catch {
    // Ignore storage failures in constrained browsers.
  }
}

function normalizePreviewConfig(config) {
  return {
    ...config,
    preview: {
      ...defaultConfig.preview,
      ...(config.preview || {})
    },
    shell: {
      ...config.shell,
      mode: config.shell?.mode || 'hybrid',
      header: config.shell?.header || 'branded',
      bottomNav: config.shell?.bottomNav ?? true,
      launchScreen: config.shell?.launchScreen || 'native-home'
    }
  };
}

function getPreviewStyleVars(config) {
  return {
    '--preview-frame-inset-top': sharedPreviewDesignSystem.spacing.frameInsetTop,
    '--preview-frame-inset-side': sharedPreviewDesignSystem.spacing.frameInsetSide,
    '--preview-frame-inset-bottom': sharedPreviewDesignSystem.spacing.frameInsetBottom,
    '--preview-spacing-content': sharedPreviewDesignSystem.spacing.content,
    '--preview-spacing-card': sharedPreviewDesignSystem.spacing.card,
    '--preview-spacing-section': sharedPreviewDesignSystem.spacing.section,
    '--preview-typography-title': sharedPreviewDesignSystem.typography.title,
    '--preview-typography-body': sharedPreviewDesignSystem.typography.body,
    '--preview-typography-caption': sharedPreviewDesignSystem.typography.caption,
    '--preview-typography-strong': sharedPreviewDesignSystem.typography.strong,
    '--preview-frame-radius': sharedPreviewDesignSystem.borderRadius.frame,
    '--preview-screen-radius': sharedPreviewDesignSystem.borderRadius.screen,
    '--preview-card-radius': sharedPreviewDesignSystem.borderRadius.card,
    '--preview-chip-radius': sharedPreviewDesignSystem.borderRadius.chip,
    '--preview-frame-shadow': sharedPreviewDesignSystem.shadows.frame,
    '--preview-card-shadow': sharedPreviewDesignSystem.shadows.card,
    '--preview-hero-shadow': sharedPreviewDesignSystem.shadows.hero,
    '--preview-device-width': sharedPreviewDesignSystem.layout.width,
    '--preview-device-height': sharedPreviewDesignSystem.layout.height,
    '--preview-frame-surface': sharedPreviewDesignSystem.colors.shell,
    '--preview-screen-surface': sharedPreviewDesignSystem.colors.screen,
    '--preview-content-surface': sharedPreviewDesignSystem.colors.content,
    '--preview-status-color': sharedPreviewDesignSystem.colors.statusText,
    '--preview-status-inverse': sharedPreviewDesignSystem.colors.inverseStatusText,
    '--preview-header-border': withAlpha(config.theme.primary, 0.08)
  };
}

function resolveSuggestedAppName(preview, url, currentName) {
  const current = String(currentName || '').trim();
  if (current && current !== defaultConfig.appName) return current;
  return preview?.branding?.brandName || preview?.appName || getDisplayAppName(currentName, url);
}

function resolveSuggestedTheme(preview, url, currentTheme) {
  const current = currentTheme || defaultConfig.theme;
  const isCustom = JSON.stringify(current) !== JSON.stringify(defaultConfig.theme);
  if (isCustom) return current;

  const host = safeHost(url);
  if (host.includes('xtremexmartialarts')) {
    return {
      primary: '#111111',
      background: '#f6f4ef',
      text: '#111111',
      accent: '#d4a44f'
    };
  }

  return preview?.theme || current;
}

function shouldSkipLiveFallbackPreview(url) {
  const host = safeHost(url);
  return [
    'myntra.com',
    'www.myntra.com',
    'flipkart.com',
    'www.flipkart.com'
  ].includes(host);
}

function createId() {
  if (globalThis.crypto?.randomUUID) {
    return globalThis.crypto.randomUUID();
  }

  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
