/**
 * Extracts the first numeric user/collector ID from a string using regex /\b\d+\b/g
 */
export const extractCollectorId = (input: string): string | null => {
  if (!input) return null;
  const regex = /\b\d+\b/g;
  const matches = input.match(regex);
  
  if (matches && matches.length > 0) {
    // Take the first match and trim it just in case, though \d shouldn't have spaces
    return matches[0].trim();
  }
  
  return null;
};
