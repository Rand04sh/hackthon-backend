import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreatePropertyDto } from './create-property.dto.js';
import { UpdatePropertyDto } from './update-property.dto.js';
import {
  PROPERTY_CURRENCIES,
  PropertySchema,
} from '../schemas/property.schema.js';

const validCreatePayload = {
  title: 'سكن طلابي مفروش',
  propertyType: 'student',
  listingType: 'rent',
  neighborhood: 'الزقزقانية',
  price: 75000,
};

const currencyErrors = (errors: { property: string }[]) =>
  errors.filter((e) => e.property === 'currency');

describe('property currency validation', () => {
  describe('CreatePropertyDto', () => {
    it('accepts SYP', async () => {
      const dto = plainToInstance(CreatePropertyDto, {
        ...validCreatePayload,
        currency: 'SYP',
      });
      const errors = await validate(dto);
      expect(currencyErrors(errors)).toHaveLength(0);
    });

    it('accepts an omitted currency (schema default applies)', async () => {
      const dto = plainToInstance(CreatePropertyDto, validCreatePayload);
      const errors = await validate(dto);
      expect(currencyErrors(errors)).toHaveLength(0);
    });

    it.each(['USD', 'EUR', 'XOF', 'SYP ', '', null])(
      'rejects invalid currency %s',
      async (currency) => {
        const dto = plainToInstance(CreatePropertyDto, {
          ...validCreatePayload,
          currency,
        });
        const errors = await validate(dto);
        expect(currencyErrors(errors).length).toBeGreaterThan(0);
      },
    );
  });

  describe('UpdatePropertyDto', () => {
    it('accepts SYP', async () => {
      const dto = plainToInstance(UpdatePropertyDto, { currency: 'SYP' });
      const errors = await validate(dto);
      expect(currencyErrors(errors)).toHaveLength(0);
    });

    it('accepts an omitted currency', async () => {
      const dto = plainToInstance(UpdatePropertyDto, { title: 'x' });
      const errors = await validate(dto);
      expect(currencyErrors(errors)).toHaveLength(0);
    });

    it.each(['USD', 'EUR', 'XOF', '', null])(
      'rejects invalid currency %s via PATCH',
      async (currency) => {
        const dto = plainToInstance(UpdatePropertyDto, { currency });
        const errors = await validate(dto);
        expect(currencyErrors(errors).length).toBeGreaterThan(0);
      },
    );
  });

  describe('Property schema', () => {
    it('restricts currency to SYP with SYP as default', () => {
      const path = PropertySchema.path('currency');
      expect(path?.options.enum).toEqual([...PROPERTY_CURRENCIES]);
      expect(PROPERTY_CURRENCIES).toEqual(['SYP']);
      expect(path?.options.default).toBe('SYP');
    });
  });
});
