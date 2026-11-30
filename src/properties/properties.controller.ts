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
import { FileFieldsInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { OptionalJwtAuthGuard } from '../auth/guards/optional-jwt-auth.guard.js';
import { PaginationQueryDto } from '../common/dto/pagination-query.dto.js';
import {
  documentFileFilter,
  MAX_DOCUMENT_SIZE_BYTES,
  MAX_VERIFICATION_DOCUMENTS,
} from './document-upload.js';
import {
  imageFileFilter,
  MAX_IMAGES_PER_PROPERTY,
} from './image-upload.js';
import { CreatePropertyDto } from './dto/create-property.dto.js';
import { PropertyQueryDto } from './dto/property-query.dto.js';
import { RejectVerificationDto } from './dto/reject-verification.dto.js';
import { SetAvailabilityDto } from './dto/set-availability.dto.js';
import { UpdatePropertyDto } from './dto/update-property.dto.js';
import { OwnershipVerificationService } from './ownership-verification.service.js';
import {
  HOUSING_TYPES,
  NEIGHBORHOODS,
} from './schemas/property.schema.js';
import { PropertiesService } from './properties.service.js';

const propertyFormFields = {
  title: { type: 'string', example: 'Furnished student housing', maxLength: 200 },
  description: { type: 'string', example: 'Spacious room with private bathroom' },
  propertyType: { type: 'string', enum: [...HOUSING_TYPES] },
  listingType: { type: 'string', enum: ['rent', 'sale'] },
  neighborhood: { type: 'string', enum: [...NEIGHBORHOODS] },
  city: { type: 'string', example: 'اللاذقية' },
  address: { type: 'string', example: 'Corniche Street' },
  latitude: { type: 'number', example: 35.531 },
  longitude: { type: 'number', example: 35.79 },
  availableFrom: { type: 'string', format: 'date' },
  price: { type: 'number', example: 75000, minimum: 0 },
  currency: { type: 'string', example: 'SYP', default: 'SYP' },
  pricePeriod: { type: 'string', enum: ['monthly', 'yearly', 'total'] },
  bedrooms: { type: 'integer', minimum: 0 },
  bathrooms: { type: 'integer', minimum: 0 },
  area: { type: 'number', minimum: 0 },
  floor: { type: 'integer', example: 2 },
  ownerPhone: { type: 'string', example: '0999123456' },
  solarPower: { type: 'boolean', example: true },
  waterWell: { type: 'boolean', example: false },
  furnished: { type: 'boolean', example: true },
  elevator: { type: 'boolean', example: false },
  nearUniversity: { type: 'boolean', example: true },
  nearTransportation: { type: 'boolean', example: false },
  transportProvided: { type: 'boolean', example: true },
  internet: { type: 'boolean', example: false },
};

// Single multipart parser for both field groups. The file size limit is
// the larger document limit; per-type validation still applies via the
// combined filter below.
const propertyFileFilter = (
  req: unknown,
  file: Express.Multer.File,
  callback: (error: Error | null, acceptFile: boolean) => void,
) => {
  if (file.fieldname === 'documents') {
    return documentFileFilter(
      req as Parameters<typeof documentFileFilter>[0],
      file,
      callback,
    );
  }
  return imageFileFilter(
    req as Parameters<typeof imageFileFilter>[0],
    file,
    callback,
  );
};

const propertyUploadOptions = {
  limits: { fileSize: MAX_DOCUMENT_SIZE_BYTES },
  fileFilter: propertyFileFilter,
};

const propertyUploadFields = [
  { name: 'images', maxCount: MAX_IMAGES_PER_PROPERTY },
  { name: 'documents', maxCount: MAX_VERIFICATION_DOCUMENTS },
];

const imagesFormField = {
  type: 'array',
  items: { type: 'string', format: 'binary' },
  description: 'Up to 10 images, 5 MB each (JPEG, PNG, GIF, WEBP, BMP)',
};

const documentsFormField = {
  type: 'array',
  items: { type: 'string', format: 'binary' },
  description:
    'Optional ownership-proof documents (PDF/image, 10 MB each, max 5). ' +
    'Uploading one resets ownership verification to pending.',
};

@ApiTags('properties')
@Controller('properties')
export class PropertiesController {
  constructor(
    private readonly propertiesService: PropertiesService,
    private readonly ownershipVerification: OwnershipVerificationService,
  ) {}

  @Post()
  @UseGuards(JwtAuthGuard)
  @UseInterceptors(
    FileFieldsInterceptor(propertyUploadFields, propertyUploadOptions),
  )
  @ApiConsumes('multipart/form-data')
  @ApiBearerAuth('access-token')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['title', 'propertyType', 'listingType', 'neighborhood', 'price'],
      properties: {
        ...propertyFormFields,
        images: imagesFormField,
        documents: documentsFormField,
      },
    },
  })
  @ApiOperation({ summary: 'Create a new property listing (owner only)' })
  create(
    @Body() createPropertyDto: CreatePropertyDto,
    @UploadedFiles()
    files: { images?: Express.Multer.File[]; documents?: Express.Multer.File[] },
    @Req() request: { user: { id: string; role: string } },
  ) {
    return this.propertiesService.create(
      createPropertyDto,
      request.user.id,
      request.user,
      files?.images ?? [],
      files?.documents ?? [],
    );
  }

  @Get()
  @ApiOperation({ summary: 'List properties with search, filters and pagination' })
  findAll(@Query() query: PropertyQueryDto) {
    return this.propertiesService.findAll(query);
  }

  @Get('my')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary:
      'List properties owned by the current user, or all properties for admins',
  })
  findMy(
    @Query() query: PropertyQueryDto,
    @Req() request: { user: { id: string; role: string } },
  ) {
    return this.propertiesService.findMyProperties(query, request.user);
  }

  @Post(':id/verification-documents')
  @UseGuards(JwtAuthGuard)
  @UseInterceptors(
    FilesInterceptor('documents', MAX_VERIFICATION_DOCUMENTS, {
      limits: { fileSize: MAX_DOCUMENT_SIZE_BYTES },
      fileFilter: documentFileFilter,
    }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiBearerAuth('access-token')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['documents'],
      properties: {
        documents: {
          type: 'array',
          items: { type: 'string', format: 'binary' },
          description: 'Up to 5 PDF/image files, 10 MB each',
        },
      },
    },
  })
  @ApiOperation({
    summary: 'Submit ownership verification documents (owner only)',
  })
  submitVerificationDocuments(
    @Param('id') id: string,
    @UploadedFiles() files: Express.Multer.File[] = [],
    @Req() request: { user: { id: string; role: string } },
  ) {
    return this.ownershipVerification.submitDocuments(
      id,
      request.user,
      files,
    );
  }

  @Get('verification/pending')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'List pending verification requests (admin only)' })
  listPendingVerifications(
    @Query() query: PaginationQueryDto,
    @Req() request: { user: { id: string; role: string } },
  ) {
    return this.ownershipVerification.listPending(query, request.user);
  }

  @Get('verification/:propertyId/documents')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Get signed URLs for verification documents (admin only)',
  })
  getVerificationDocuments(
    @Param('propertyId') propertyId: string,
    @Req() request: { user: { id: string; role: string } },
  ) {
    return this.ownershipVerification.getDocumentUrls(
      propertyId,
      request.user,
    );
  }

  @Post('verification/:propertyId/approve')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Approve a verification request (admin only)' })
  approveVerification(
    @Param('propertyId') propertyId: string,
    @Req() request: { user: { id: string; role: string } },
  ) {
    return this.ownershipVerification.approve(propertyId, request.user);
  }

  @Post('verification/:propertyId/reject')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Reject a verification request (admin only)' })
  rejectVerification(
    @Param('propertyId') propertyId: string,
    @Body() dto: RejectVerificationDto,
    @Req() request: { user: { id: string; role: string } },
  ) {
    return this.ownershipVerification.reject(
      propertyId,
      request.user,
      dto.reason,
    );
  }

  @Get(':id')
  @UseGuards(OptionalJwtAuthGuard)
  @ApiOperation({
    summary:
      'Get a single property (public sees active only; owner/admin see any status)',
  })
  findOne(
    @Param('id') id: string,
    @Req() request: { user?: { id: string; role: string } },
  ) {
    return this.propertiesService.findOne(id, request.user);
  }

  @Patch(':id/availability')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Pause or republish a listing (owner or admin)',
  })
  setAvailability(
    @Param('id') id: string,
    @Body() dto: SetAvailabilityDto,
    @Req() request: { user: { id: string; role: string } },
  ) {
    return this.propertiesService.setAvailability(id, request.user, dto.status);
  }

  @Patch(':id')
  @UseGuards(JwtAuthGuard)
  @UseInterceptors(
    FileFieldsInterceptor(propertyUploadFields, propertyUploadOptions),
  )
  @ApiConsumes('multipart/form-data')
  @ApiBearerAuth('access-token')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        ...propertyFormFields,
        images: imagesFormField,
        documents: documentsFormField,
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
    @UploadedFiles()
    files: { images?: Express.Multer.File[]; documents?: Express.Multer.File[] },
    @Req() request: { user: { id: string; role: string } },
  ) {
    return this.propertiesService.update(
      id,
      updatePropertyDto,
      request.user,
      files?.images ?? [],
      files?.documents ?? [],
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

  @Post(':id/unhide')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Restore a report-hidden property to active (admin only)',
  })
  unhide(
    @Param('id') id: string,
    @Req() request: { user: { id: string; role: string } },
  ) {
    return this.propertiesService.unhide(id, request.user);
  }

  @Patch(':id/rent')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Mark a property as rented (owner or admin)' })
  markAsRented(
    @Param('id') id: string,
    @Req() request: { user: { id: string; role: string } },
  ) {
    return this.propertiesService.markAsRented(id, request.user);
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
