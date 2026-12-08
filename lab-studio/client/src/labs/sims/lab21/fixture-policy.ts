/**
 * A curated projection of the Lab 21 marketplace-policy example (labs/lab21.md, section 21.3) for the managed-settings console.
 * Everything here is data bundled at build time: the console never fetches anything. lab-studio/server/tests/lab21-fixture-parity.test.ts
 * reads the lab's own JSON block and the lab's figure and fails when this file drifts from either.
 */

/** A marketplace source object, as the lab's JSON writes it. */
export interface MarketplaceSource {
  readonly source: "github";
  readonly repo: string;
}

/** One entry of the `extraKnownMarketplaces` map: a name that points at a `source` object. */
export interface RegisteredMarketplace {
  readonly source: MarketplaceSource;
  readonly autoUpdate: boolean;
}

export interface TelemetrySettings {
  readonly enabled: boolean;
  readonly endpoint: string;
  readonly protocol: string;
  readonly captureContent: boolean;
  readonly lockCaptureContent: boolean;
  readonly serviceName: string;
  readonly resourceAttributes: Readonly<Record<string, string>>;
  readonly headers: Readonly<Record<string, string>>;
}

/** The combined `copilot/managed-settings.json` the lab shows. */
export interface ManagedSettings {
  readonly extraKnownMarketplaces: Readonly<Record<string, RegisteredMarketplace>>;
  readonly enabledPlugins: Readonly<Record<string, boolean>>;
  readonly strictKnownMarketplaces: readonly MarketplaceSource[];
  readonly telemetry: TelemetrySettings;
}

/** The JSON block of labs/lab21.md section 21.3, key for key. */
export const EXAMPLE_MANAGED_SETTINGS: ManagedSettings = {
  extraKnownMarketplaces: {
    "contoso-plugins": {
      source: { source: "github", repo: "contoso-internal/enterprise-copilot-harness" },
      autoUpdate: false,
    },
  },
  enabledPlugins: {
    "enterprise-harness@contoso-plugins": true,
  },
  strictKnownMarketplaces: [
    { source: "github", repo: "contoso-internal/enterprise-copilot-harness" },
    { source: "github", repo: "github/copilot-plugins" },
    { source: "github", repo: "github/awesome-copilot" },
  ],
  telemetry: {
    enabled: true,
    endpoint: "https://otel.contoso.example",
    protocol: "http/protobuf",
    captureContent: false,
    lockCaptureContent: true,
    serviceName: "copilot-enterprise",
    resourceAttributes: { "deployment.environment": "production" },
    headers: {},
  },
};

/** Where the file lives: the selected source org's `.github-private` repository (labs/lab21.md section 21.3). */
export const POLICY_REPO = ".github-private";
export const POLICY_FILE = "copilot/managed-settings.json";

/**
 * The example source orgs AI Controls offers. `contoso-internal` owns the lab's marketplace repository, and `ms-mfg-community` is the
 * org whose `.github-private` the lab's figure was captured from. They are examples: nothing here talks to GitHub.
 */
export const SOURCE_ORGS: readonly string[] = ["contoso-internal", "ms-mfg-community"];

/** A marketplace source a learner can try to install from, with what the lab's figure says about it. */
export interface InstallSource {
  readonly repo: string;
  readonly blurb: string;
}

/** The four sources of the figure's "Allowed" and "Unapproved External Marketplace" cards, in that order. */
export const INSTALL_SOURCES: readonly InstallSource[] = [
  { repo: "contoso-internal/enterprise-copilot-harness", blurb: "internal role bundle" },
  { repo: "github/copilot-plugins", blurb: "first-party GitHub marketplace" },
  { repo: "github/awesome-copilot", blurb: "first-party curated collection" },
  { repo: "random-org/unreviewed-plugins", blurb: "unapproved external marketplace" },
];

/** The three marketplace keys and the shape the lab gives each one (labs/lab21.md, "The three marketplace keys have different shapes"). */
export const KEY_SHAPES = {
  extraKnownMarketplaces: "named-object map",
  enabledPlugins: "boolean map",
  strictKnownMarketplaces: "array of marketplace objects",
} as const;

export type MarketplaceKey = keyof typeof KEY_SHAPES;

/**
 * The one job each key does, which the console shows in each pane's head: the lab's example "registers the internal bundle
 * marketplace, requires its plugin, and explicitly allows" the sources (21.3). Registering, enabling and allowing are three
 * separate things, and only the last decides what Try install admits.
 */
export const KEY_JOBS: Readonly<Record<MarketplaceKey, string>> = {
  extraKnownMarketplaces: "registers a marketplace",
  enabledPlugins: "enables a plugin",
  strictKnownMarketplaces: "allows a source",
};
