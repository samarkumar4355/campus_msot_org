export {
  EXTERNAL_ACCOUNT_PLATFORMS,
  isExternalAccountPlatform,
  normalizePhone,
  normalizePlatformHandle,
  normalizeProfileLink,
  normalizeResumeUrl,
  PLATFORM_LABELS,
  PROFILE_HANDLE_PLATFORMS,
  type ExternalAccountPlatform,
  type NormalizedHandle,
  type NormalizedLink,
  type NormalizeError,
  type NormalizeErrorCode,
  type NormalizeResult,
  type ProfileHandlePlatform,
} from "./normalize";
export { editProfileSchema, type EditProfileInput } from "./edit";
export { buildProfileSlugBase, generateProfileSlug, PROFILE_SLUG_PATTERN } from "./slug";
