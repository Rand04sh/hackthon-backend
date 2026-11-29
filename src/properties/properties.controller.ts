import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import {
  imageFileFilter,
  MAX_IMAGE_SIZE_BYTES,
  MAX_IMAGES_PER_PROPERTY,
} from './image-upload.js';
import { CreatePropertyDto } from './dto/create-property.dto.js';
import { PropertyQueryDto } from './dto/property-query.dto.js';
import { UpdatePropertyDto } from './dto/update-property.dto.js';
import {
  HOUSING_TYPES,
  NEIGHBORHOODS,
} from './schemas/property.schema.js';
import { PropertiesService } from './properties.service.js';

const propertyFormFields = {
  title: { type: 'string', example: 'سكن طلابي مفروش', maxLength: 200 },
  description: { type: 'string', example: 'غرفة واسعة مع حمام خاص' },
  propertyType: { type: 'string', enum: [...HOUSING_TYPES] },
  neighborhood: { type: 'string', enum: [...NEIGHBORHOODS] },
  price: { type: 'number', example: 75000, minimum: 0 },
  currency: { type: 'string', example: 'SYP', default: 'SYP' },
  bedrooms: { type: 'integer', minimum: 0 },
  bathrooms: { type: 'integer', minimum: 0 },
  area: { type: 'number', minimum: 0 },
};

const imagesFormField = {
  type: 'array',
  items: { type: 'string', format: 'binary' },
  description: 'Up to 10 images, 5 MB each (JPEG, PNG, GIF, WEBP, BMP)',
};

@ApiTags('properties')
@Controller('properties')
export class PropertiesController {
  constructor(private readonly propertiesService: PropertiesService) {}

  @Post()
  @UseGuards(JwtAuthGuard)
  @UseInterceptors(
    FilesInterceptor('images', MAX_IMAGES_PER_PROPERTY, {
      limits: { fileSize: MAX_IMAGE_SIZE_BYTES },
      fileFilter: imageFileFilter,
    }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiBearerAuth('access-token')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['title', 'propertyType', 'neighborhood', 'price'],
      properties: { ...propertyFormFields, images: imagesFormField },
    },
  })
  @ApiOperation({ summary: 'Create a new property listing' })
  create(
    @Body() createPropertyDto: CreatePropertyDto,
    @UploadedFiles() files: Express.Multer.File[] = [],
    @Req() request: { user: { id: string; role: string } },
  ) {
    return this.propertiesService.create(
      createPropertyDto,
      request.user.id,
      files,
    );
  }

  @Get()
  @ApiOperation({ summary: 'List properties with search, filters and pagination' })
  findAll(@Query() query: PropertyQueryDto) {
    return this.propertiesService.findAll(query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a single property' })
  findOne(@Param('id') id: string) {
    return this.propertiesService.findOne(id);
  }

  @Patch(':id')
  @UseGuards(JwtAuthGuard)
  @UseInterceptors(
    FilesInterceptor('images', MAX_IMAGES_PER_PROPERTY, {
      limits: { fileSize: MAX_IMAGE_SIZE_BYTES },
      fileFilter: imageFileFilter,
    }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiBearerAuth('access-token')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        ...propertyFormFields,
        images: imagesFormField,
        clearImages: {
          type: 'boolean',
          description:
            'Set to true to remove all images. Ignored when new image files are uploaded.',
        },
      },
    },
  })
  @ApiOperation({ summary: 'Update a property (owner or admin)' })
  update(
    @Param('id') id: string,
    @Body() updatePropertyDto: UpdatePropertyDto,
    @UploadedFiles() files: Express.Multer.File[] = [],
    @Req() request: { user: { id: string; role: string } },
  ) {
    return this.propertiesService.update(
      id,
      updatePropertyDto,
      request.user,
      files,
    );
  }

  @Post(':id/confirm')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Confirm a property listing (owner or admin)' })
  confirm(
    @Param('id') id: string,
    @Req() request: { user: { id: string; role: string } },
  ) {
    return this.propertiesService.confirm(id, request.user);
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Delete a property (owner or admin)' })
  remove(
    @Param('id') id: string,
    @Req() request: { user: { id: string; role: string } },
  ) {
    return this.propertiesService.remove(id, request.user);
  }
}
