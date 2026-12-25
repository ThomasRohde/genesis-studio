/**
 * The public half of the key that signs releases, as base64 of its SPKI form. `node build/sign.ts key` makes the pair and prints this half.
 * While it is empty the app installs no update by itself. It only says that there is a new version, and opens the page of the release.
 */
export const RELEASE_KEY = 'MCowBQYDK2VwAyEA3Psv3yQP6wBIHvKxl4aYB5O1TenrMpEaGJUTyYfUmGA=';
