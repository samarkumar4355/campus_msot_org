// @campus-msot/core/settings: typed system settings (internal; Phase 5 adds authz and audit).
export {
  isSettingKey,
  SETTING_KEYS,
  settingDefaults,
  SETTINGS,
  type SettingDefinition,
  type SettingKey,
  type Settings,
  type SettingValue,
} from "./registry";
export {
  getSetting,
  getSettingDetails,
  SettingValidationError,
  setSetting,
  type SettingDetails,
} from "./store";
export { bootstrapSettings } from "./bootstrap";
