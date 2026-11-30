/**
 * Strict boolean transform for multipart/form-data and query-string values.
 * Accepts only true/false booleans and 'true'/'false' strings; anything else
 * is returned unchanged so @IsBoolean() rejects it.
 */
export function toStrictBoolean({ value }: { value: unknown }) {
  if (value === true || value === 'true') {
    return true;
  }
  if (value === false || value === 'false') {
    return false;
  }
  return value;
}
