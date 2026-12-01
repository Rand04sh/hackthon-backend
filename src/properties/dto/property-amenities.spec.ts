import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreatePropertyDto } from './create-property.dto.js';
import { UpdatePropertyDto } from './update-property.dto.js';
import { PropertyQueryDto } from './property-query.dto.js';
import { PropertySchema } from '../schemas/property.schema.js';

const validCreatePayload = {
  title: 'سكن طلابي مفروش',
  propertyType: 'student',
  listingType: 'rent',
  neighborhood: 'الزقزقانية',
  price: 75000,
};

const AMENITY_FIELDS = [
  'hasSolarPower',
  'nearUniversity',
  'nearTransportation',
] as const;

const amenityErrors = (errors: { property: string }[]) =>
  errors.filter((e) => AMENITY_FIELDS.includes(e.property as never));

describe('property amenity fields', () => {
  describe('CreatePropertyDto', () => {
    it('accepts all three amenities as booleans', async () => {
      const dto = plainToInstance(CreatePropertyDto, {
        ...validCreatePayload,
        hasSolarPower: true,
        nearUniversity: true,
        nearTransportation: false,
      });
      const errors = await validate(dto);
      expect(amenityErrors(errors)).toHaveLength(0);
      expect(dto.hasSolarPower).toBe(true);
      expect(dto.nearUniversity).toBe(true);
      expect(dto.nearTransportation).toBe(false);
    });

    it('accepts multipart string values "true" and "false"', async () => {
      const dto = plainToInstance(CreatePropertyDto, {
        ...validCreatePayload,
        hasSolarPower: 'true',
        nearUniversity: 'true',
        nearTransportation: 'false',
      });
      const errors = await validate(dto);
      expect(amenityErrors(errors)).toHaveLength(0);
      expect(dto.hasSolarPower).toBe(true);
      expect(dto.nearUniversity).toBe(true);
      expect(dto.nearTransportation).toBe(false);
    });

    it('accepts omitted amenities (schema default applies)', async () => {
      const dto = plainToInstance(CreatePropertyDto, validCreatePayload);
      const errors = await validate(dto);
      expect(amenityErrors(errors)).toHaveLength(0);
      expect(dto.hasSolarPower).toBeUndefined();
    });

    it.each(['yes', '1', '0', '', 'TRUE', 'on', null])(
      'rejects invalid amenity value %s',
      async (value) => {
        const dto = plainToInstance(CreatePropertyDto, {
          ...validCreatePayload,
          hasSolarPower: value,
        });
        const errors = await validate(dto);
        expect(
          amenityErrors(errors).some((e) => e.property === 'hasSolarPower'),
        ).toBe(true);
      },
    );

    it('rejects null amenity values', async () => {
      const dto = plainToInstance(CreatePropertyDto, {
        ...validCreatePayload,
        hasSolarPower: null,
        nearUniversity: null,
        nearTransportation: null,
      });
      const errors = await validate(dto);
      expect(amenityErrors(errors)).toHaveLength(3);
    });
  });

  describe('UpdatePropertyDto', () => {
    it('accepts a single amenity without touching the others', async () => {
      const dto = plainToInstance(UpdatePropertyDto, {
        hasSolarPower: 'true',
      });
      const errors = await validate(dto);
      expect(amenityErrors(errors)).toHaveLength(0);
      expect(dto.hasSolarPower).toBe(true);
      expect(dto.nearUniversity).toBeUndefined();
      expect(dto.nearTransportation).toBeUndefined();
    });

    it('accepts "false" to turn an amenity off', async () => {
      const dto = plainToInstance(UpdatePropertyDto, {
        nearTransportation: 'false',
      });
      const errors = await validate(dto);
      expect(amenityErrors(errors)).toHaveLength(0);
      expect(dto.nearTransportation).toBe(false);
    });

    it('rejects invalid amenity values', async () => {
      const dto = plainToInstance(UpdatePropertyDto, {
        nearUniversity: 'maybe',
      });
      const errors = await validate(dto);
      expect(
        amenityErrors(errors).some((e) => e.property === 'nearUniversity'),
      ).toBe(true);
    });

    it('rejects null amenity values', async () => {
      const dto = plainToInstance(UpdatePropertyDto, {
        hasSolarPower: null,
        nearUniversity: null,
        nearTransportation: null,
      });
      const errors = await validate(dto);
      expect(amenityErrors(errors)).toHaveLength(3);
    });
  });

  describe('PropertyQueryDto', () => {
    it.each(['true', 'false', true, false])(
      'accepts amenity filter value %s',
      async (value) => {
        const dto = plainToInstance(PropertyQueryDto, {
          hasSolarPower: value,
        });
        const errors = await validate(dto);
        expect(amenityErrors(errors)).toHaveLength(0);
      },
    );

    it('transforms "true"/"false" strings to booleans', async () => {
      const dto = plainToInstance(PropertyQueryDto, {
        hasSolarPower: 'true',
        nearTransportation: 'false',
      });
      await validate(dto);
      expect(dto.hasSolarPower).toBe(true);
      expect(dto.nearTransportation).toBe(false);
    });

    it('rejects invalid amenity filter values', async () => {
      const dto = plainToInstance(PropertyQueryDto, {
        nearTransportation: 'yes',
      });
      const errors = await validate(dto);
      expect(
        amenityErrors(errors).some(
          (e) => e.property === 'nearTransportation',
        ),
      ).toBe(true);
    });

    it('rejects null amenity filter values', async () => {
      const dto = plainToInstance(PropertyQueryDto, {
        hasSolarPower: null,
        nearUniversity: null,
      });
      const errors = await validate(dto);
      expect(amenityErrors(errors)).toHaveLength(2);
    });
  });

  describe('removed amenity', () => {
    it('hasWellWater is no longer a schema path', () => {
      expect(PropertySchema.path('hasWellWater')).toBeUndefined();
    });

  });

  describe('Property schema', () => {
    it.each(AMENITY_FIELDS)('defines %s as Boolean default false', (field) => {
      const path = PropertySchema.path(field);
      expect(path?.instance).toBe('Boolean');
      expect(path?.options.default).toBe(false);
    });
  });
});
