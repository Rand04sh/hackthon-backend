import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreatePropertyDto } from './create-property.dto.js';
import { UpdatePropertyDto } from './update-property.dto.js';
import { PropertyQueryDto } from './property-query.dto.js';
import { CreateSavedSearchDto } from '../../saved-searches/dto/create-saved-search.dto.js';
import {
  FEATURE_KEYS,
  LISTING_TYPES,
  PropertySchema,
} from '../schemas/property.schema.js';

const validCreatePayload = {
  title: 'سكن طلابي مفروش',
  propertyType: 'student',
  listingType: 'rent',
  neighborhood: 'الزقزقانية',
  price: 75000,
};

const errorsFor = (errors: { property: string }[], property: string) =>
  errors.filter((e) => e.property === property);

describe('MVP property constraints', () => {
  describe('listing type (rent only)', () => {
    it('exposes rent as the only listing type', () => {
      expect(LISTING_TYPES).toEqual(['rent']);
    });

    it('accepts rent on create', async () => {
      const dto = plainToInstance(CreatePropertyDto, {
        ...validCreatePayload,
        listingType: 'rent',
      });
      const errors = await validate(dto);
      expect(errorsFor(errors, 'listingType')).toHaveLength(0);
    });

    it.each(['sale', 'buy', 'all', ''])('rejects listingType %s on create', async (listingType) => {
      const dto = plainToInstance(CreatePropertyDto, {
        ...validCreatePayload,
        listingType,
      });
      const errors = await validate(dto);
      expect(errorsFor(errors, 'listingType').length).toBeGreaterThan(0);
    });

    it('rejects sale on update', async () => {
      const dto = plainToInstance(UpdatePropertyDto, { listingType: 'sale' });
      const errors = await validate(dto);
      expect(errorsFor(errors, 'listingType').length).toBeGreaterThan(0);
    });

    it('rejects sale as a search filter', async () => {
      const dto = plainToInstance(PropertyQueryDto, { listingType: 'sale' });
      const errors = await validate(dto);
      expect(errorsFor(errors, 'listingType').length).toBeGreaterThan(0);
    });

    it('rejects sale in saved searches', async () => {
      const dto = plainToInstance(CreateSavedSearchDto, {
        name: 'بحث',
        listingType: 'sale',
      });
      const errors = await validate(dto);
      expect(errorsFor(errors, 'listingType').length).toBeGreaterThan(0);
    });
  });

  describe('water well removal', () => {
    it('does not expose waterWell as a feature key', () => {
      expect(FEATURE_KEYS).not.toContain('waterWell');
      expect(FEATURE_KEYS).not.toContain('hasWellWater');
    });

    it('rejects waterWell as a feature filter', async () => {
      const dto = plainToInstance(PropertyQueryDto, {
        features: ['waterWell'],
      });
      const errors = await validate(dto);
      expect(errorsFor(errors, 'features').length).toBeGreaterThan(0);
    });

    it('has no waterWell path inside the features subdocument', () => {
      expect(PropertySchema.path('features.waterWell')).toBeUndefined();
      expect(PropertySchema.path('features.solarPower')).toBeDefined();
    });
  });
});
