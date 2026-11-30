import {
  FEATURE_KEYS,
  type FeatureKey,
  type PropertyFeatures,
} from './schemas/property.schema.js';

/**
 * Maps the stored property document onto the lifecycle statuses the
 * frontend understands:
 *   active | pending | rejected | expired | unavailable
 *
 * Internal values are preserved in the database ('hidden', 'rented',
 * verification flags) so existing moderation flows keep working; only the
 * API surface is translated here.
 */
export function toFrontendStatus(property: {
  status?: string;
  verificationStatus?: string;
  hiddenByVerificationRejection?: boolean;
  hiddenByReport?: boolean;
}): string {
  if (
    property.verificationStatus === 'rejected' ||
    property.hiddenByVerificationRejection === true
  ) {
    return 'rejected';
  }
  if (property.status === 'pending') {
    return 'pending';
  }
  if (
    property.status === 'unavailable' ||
    property.status === 'rented' ||
    property.hiddenByReport === true
  ) {
    return 'unavailable';
  }
  if (property.status === 'hidden') {
    return 'expired';
  }
  return 'active';
}

function refId(value: unknown): string {
  if (value && typeof value === 'object' && '_id' in value) {
    return String((value as { _id: unknown })._id);
  }
  return String(value);
}

function buildFeatures(property: Record<string, unknown>): PropertyFeatures {
  const stored = (property.features ?? {}) as Partial<PropertyFeatures>;
  const features = {} as PropertyFeatures;
  for (const key of FEATURE_KEYS) {
    features[key] = stored[key] === true;
  }
  // Legacy documents only carry the three flat amenity booleans.
  if (property.features == null) {
    features.solarPower = property.hasSolarPower === true;
    features.nearUniversity = property.nearUniversity === true;
    features.nearTransportation = property.nearTransportation === true;
  } else {
    // Flat booleans on newer docs take precedence when explicitly set.
    if (typeof property.solarPower === 'boolean') {
      features.solarPower = property.solarPower;
    }
    if (typeof property.nearUniversity === 'boolean') {
      features.nearUniversity = property.nearUniversity;
    }
    if (typeof property.nearTransportation === 'boolean') {
      features.nearTransportation = property.nearTransportation;
    }
  }
  // hasSolarPower is the legacy alias for features.solarPower.
  if (property.hasSolarPower === true) {
    features.solarPower = true;
  }
  return features;
}

/**
 * Serializes a property document (lean or populated) into the exact shape
 * the frontend `Property` type expects.
 */
export function toApiProperty(property: unknown): Record<string, unknown> {
  const p = { ...(property as Record<string, unknown>) };
  const owner = p.owner as { _id?: unknown; name?: string } | undefined;
  const features = buildFeatures(p);
  const images = Array.isArray(p.images)
    ? (p.images as { url?: string }[]).map((image) => image.url ?? image)
    : [];
  const location = p.location as { lat: number; lng: number } | undefined;

  return {
    id: String(p._id ?? p.id),
    title: p.title,
    description: p.description ?? '',
    propertyType: p.propertyType,
    listingType: p.listingType ?? null,
    city: p.city ?? 'اللاذقية',
    neighborhood: p.neighborhood,
    address: p.address ?? '',
    location: location ? [location.lat, location.lng] : undefined,
    availableFrom: p.availableFrom ?? null,
    price: p.price,
    currency: p.currency ?? 'SYP',
    pricePeriod: p.pricePeriod ?? null,
    area: p.area ?? null,
    bedrooms: p.bedrooms ?? null,
    bathrooms: p.bathrooms ?? null,
    floor: p.floor ?? null,
    images,
    features,
    owner: {
      id: owner ? refId(owner) : '',
      name: owner?.name ?? '',
      phone: p.ownerPhone ?? '',
    },
    status: toFrontendStatus(p),
    rejectionReason: p.verificationRejectionReason ?? null,
    isVerified: p.verificationStatus === 'approved',
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
    lastConfirmedAt: p.lastConfirmedAt ?? null,
    // Legacy flat amenity fields kept for backward compatibility.
    hasSolarPower: features.solarPower,
    nearUniversity: features.nearUniversity,
    nearTransportation: features.nearTransportation,
    verificationStatus: p.verificationStatus,
  };
}
