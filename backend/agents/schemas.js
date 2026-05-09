import { z } from 'zod';

const themeSchema = z.object({
  primary: z.string(),
  background: z.string(),
  text: z.string(),
  accent: z.string()
});

const linkSchema = z.object({
  label: z.string(),
  href: z.string()
});

const fieldSchema = z.object({
  name: z.string(),
  label: z.string(),
  type: z.string(),
  required: z.boolean().default(false),
  placeholder: z.string().nullable().default(null)
});

const itemSchema = z.object({
  title: z.string(),
  subtitle: z.string().nullable().default(null),
  description: z.string().nullable().default(null),
  image: z.string().nullable().default(null),
  href: z.string().nullable().default(null),
  badge: z.string().nullable().default(null),
  aspectRatio: z.number().nullable().default(null)
});

const styleTokenSchema = z.object({
  typography: z.object({
    titleSize: z.string().nullable().default(null),
    bodySize: z.string().nullable().default(null),
    titleWeight: z.string().nullable().default(null),
    bodyWeight: z.string().nullable().default(null),
    align: z.enum(['left', 'center', 'spread']).default('left')
  }).default({}),
  spacing: z.object({
    paddingX: z.string().nullable().default(null),
    paddingY: z.string().nullable().default(null),
    gap: z.string().nullable().default(null),
    sectionGap: z.string().nullable().default(null)
  }).default({}),
  colors: z.object({
    background: z.string().nullable().default(null),
    text: z.string().nullable().default(null),
    accent: z.string().nullable().default(null),
    gradient: z.string().nullable().default(null)
  }).default({}),
  layout: z.object({
    columns: z.number().int().min(1).max(4).default(1),
    fullBleed: z.boolean().default(false),
    imageRatio: z.number().nullable().default(null),
    imageFit: z.enum(['cover', 'contain']).default('cover')
  }).default({})
});

const componentSchema = z.object({
  id: z.string(),
  sourceTag: z.string(),
  nativeType: z.enum([
    'nav-bar',
    'hero',
    'brand-header',
    'hero-banner',
    'promo-section',
    'product-carousel',
    'category-strip',
    'feature-grid',
    'full-width-image-section',
    'button-group',
    'form',
    'card-grid',
    'list',
    'media-strip',
    'info-block',
    'data-table',
    'fallback'
  ]),
  role: z.string(),
  label: z.string().nullable().default(null),
  title: z.string().nullable().default(null),
  text: z.string().nullable().default(null),
  image: z.string().nullable().default(null),
  href: z.string().nullable().default(null),
  action: z.string().nullable().default(null),
  supportLevel: z.enum(['native', 'hybrid', 'fallback']).default('native'),
  items: z.array(itemSchema).default([]),
  fields: z.array(fieldSchema).default([]),
  style: z.object({
    emphasis: z.enum(['hero', 'primary', 'secondary', 'neutral']).default('neutral'),
    columns: z.number().int().min(1).max(4).default(1),
    align: z.enum(['left', 'center', 'spread']).default('left')
  }).default({}),
  styleTokens: styleTokenSchema.default({})
});

const pageSchema = z.object({
  id: z.string(),
  url: z.string(),
  path: z.string(),
  title: z.string(),
  kind: z.enum(['home', 'blog', 'catalog', 'dashboard', 'form', 'content', 'account']),
  summary: z.string(),
  supportLevel: z.enum(['native', 'hybrid', 'fallback']).default('native'),
  components: z.array(componentSchema).default([]),
  styleTokens: styleTokenSchema.default({})
});

export const analyzerSchema = z.object({
  url: z.string(),
  title: z.string(),
  metaDescription: z.string(),
  navigationLinks: z.array(linkSchema),
  branding: z.object({
    logoUrl: z.string().nullable().default(null),
    iconUrl: z.string().nullable().default(null),
    ogImageUrl: z.string().nullable().default(null),
    themeColor: z.string().nullable().default(null),
    siteName: z.string().nullable().default(null)
  }).default({}),
  mobileSignals: z.object({
    hasViewportMeta: z.boolean().default(false),
    viewportContent: z.string().nullable().default(null),
    viewportMentionsDeviceWidth: z.boolean().default(false),
    viewportMentionsNoScaling: z.boolean().default(false),
    mediaQueryCount: z.number().default(0),
    hasResponsiveClasses: z.boolean().default(false),
    hasDesktopWidthHints: z.boolean().default(false),
    tableCount: z.number().default(0),
    likelyDesktopPortal: z.boolean().default(false),
    usesBootstrap: z.boolean().default(false),
    usesReactShell: z.boolean().default(false),
    hasAppMountRoot: z.boolean().default(false),
    loginShellDetected: z.boolean().default(false),
    bodyTextLength: z.number().default(0)
  }).default({}),
  contentTypes: z.array(z.string()),
  siteCategory: z.enum(['ecommerce', 'blog', 'dashboard', 'portal', 'marketing', 'generic']),
  sections: z.array(z.object({
    heading: z.string(),
    type: z.string(),
    summary: z.string()
  })),
  forms: z.array(z.object({
    pageId: z.string(),
    action: z.string().nullable().default(null),
    method: z.string().default('GET'),
    fields: z.array(fieldSchema).default([])
  })).default([]),
  dataEndpoints: z.array(z.object({
    url: z.string(),
    kind: z.enum(['json', 'graphql', 'form-action', 'unknown']).default('unknown')
  })).default([]),
  pages: z.array(pageSchema).default([]),
  scrapeWarnings: z.array(z.string()).default([])
});

export const conversionModeSchema = z.object({
  siteReadiness: z.enum(['content-structured', 'interaction-heavy', 'portal-complex']),
  conversionMode: z.enum(['native-reconstruction', 'native-reconstruction-with-fallback']),
  layoutStrategy: z.enum(['mobile-first', 'adaptive-native', 'dashboard-density']),
  confidence: z.number(),
  summary: z.string(),
  reasons: z.array(z.string()),
  recommendedEnhancements: z.array(z.string())
});

export const structureSchema = z.object({
  appName: z.string(),
  appType: z.enum(['ecommerce', 'blog', 'dashboard', 'portal', 'generic']),
  tabs: z.array(z.string()),
  theme: themeSchema,
  navigation: z.array(z.object({
    name: z.string(),
    route: z.string(),
    source: z.string(),
    pageId: z.string().nullable().default(null)
  })),
  screens: z.array(z.object({
    id: z.string(),
    route: z.string(),
    title: z.string(),
    kind: z.string(),
    sourcePageId: z.string()
  })),
  dataStrategy: z.object({
    client: z.enum(['fetch', 'axios']),
    cache: z.enum(['async-storage', 'sqlite']),
    offlineMode: z.boolean()
  }),
  nativeFeatures: z.object({
    pushNotifications: z.boolean(),
    cameraUpload: z.boolean(),
    fileUpload: z.boolean(),
    gestures: z.boolean()
  }),
  fallback: z.object({
    enabled: z.boolean(),
    unsupportedPages: z.array(z.string())
  })
});

export const uiSchema = z.object({
  screens: z.array(z.object({
    id: z.string(),
    route: z.string(),
    title: z.string(),
    kind: z.string(),
    summary: z.string(),
    sourcePageId: z.string(),
    supportLevel: z.enum(['native', 'hybrid', 'fallback']),
    dataSource: z.object({
      type: z.enum(['static', 'json', 'form', 'fallback-web']),
      endpoint: z.string().nullable().default(null),
      cacheKey: z.string()
    }),
    components: z.array(componentSchema).default([]),
    styleTokens: styleTokenSchema.default({})
  })),
  reusableComponents: z.array(z.string()).default([]),
  unsupportedPages: z.array(z.object({
    title: z.string(),
    url: z.string(),
    reason: z.string()
  })).default([])
});

export const generatedFilesSchema = z.object({
  files: z.array(z.object({
    path: z.string(),
    content: z.string()
  }))
});

export const optimizationSchema = z.object({
  suggestions: z.array(z.string()),
  offlineStrategy: z.string(),
  notificationIdeas: z.array(z.string()),
  performancePlan: z.array(z.string()).default([])
});
