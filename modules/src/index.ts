import { createModuleRegistry } from "@pubcommand/core";
import { manifest as aggregator } from "../aggregator/manifest";
import { manifest as charts } from "../charts/manifest";
import { manifest as copyTools } from "../copy-tools/manifest";
import { manifest as editorial } from "../editorial/manifest";
import { manifest as example } from "../example/manifest";
import { manifest as forms } from "../forms/manifest";
import { manifest as funnels } from "../funnels/manifest";
import { manifest as intel } from "../intel/manifest";
import { manifest as vidripper } from "../vidripper/manifest";
import { manifest as knowledge } from "../knowledge/manifest";
import { manifest as miniblog } from "../miniblog/manifest";
import { manifest as performance } from "../performance/manifest";
import { manifest as reporting } from "../reporting/manifest";
import { manifest as promoStudio } from "../promo-studio/manifest";
import { manifest as pubsetup } from "../pubsetup/manifest";
import { manifest as research } from "../research/manifest";
import { manifest as rooms } from "../rooms/manifest";
import { manifest as settings } from "../settings/manifest";
import { manifest as testimonials } from "../testimonials/manifest";
import { manifest as wiki } from "../wiki/manifest";
import { manifest as support } from "../support/manifest";
import { manifest as websites } from "../websites/manifest";

export const moduleManifests = [
  example,
  knowledge,
  editorial,
  performance,
  reporting,
  promoStudio,
  research,
  copyTools,
  aggregator,
  intel,
  vidripper,
  forms,
  charts,
  funnels,
  miniblog,
  websites,
  rooms,
  pubsetup,
  wiki,
  testimonials,
  support,
  settings,
] as const;

export const moduleRegistry = createModuleRegistry(moduleManifests);

export const PRODUCT_MODULE_IDS = [
  "knowledge",
  "editorial",
  "performance",
  "reporting",
  "promo-studio",
  "research",
  "copy-tools",
  "aggregator",
  "intel",
  "vidripper",
  "forms",
  "charts",
  "funnels",
  "miniblog",
  "websites",
  "rooms",
  "pubsetup",
  "wiki",
  "testimonials",
  "support",
] as const;

export {
  aggregator,
  charts,
  copyTools,
  editorial,
  example,
  forms,
  funnels,
  intel,
  vidripper,
  knowledge,
  miniblog,
  performance,
  promoStudio,
  pubsetup,
  reporting,
  research,
  rooms,
  settings,
  testimonials,
  wiki,
  support,
  websites,
};

