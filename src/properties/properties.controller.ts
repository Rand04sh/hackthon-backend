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
import { PaginationQueryDto } from '../common/dto/pagination-query.dto.js';
import {
  documentFileFilter,
  MAX_DOCUMENT_SIZE_BYTES,
  MAX_VERIFICATION_DOCUMENTS,
} from './document-upload.js';
import {
  imageFileFilter,
  MAX_IMAGE_SIZE_BYTES,
  MAX_IMAGES_PER_PROPERTY,
} from './image-upload.js';
import { CreatePropertyDto } from './dto/create-property.dto.js';
import { PropertyQueryDto } from './dto/property-query.dto.js';
import { RejectVerificationDto } from './dto/reject-verification.dto.js';
import { UpdatePropertyDto } from './dto/update-property.dto.js';
import { OwnershipVerificationService } from './ownership-verification.service.js';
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
  hasSolarPower: { type: 'boolean', example: true },
  nearUniversity: { type: 'boolean', example: true },
  nearTransportation: { type: 'boolean', example: false },
};

const imagesFormField = {
  type: 'array',
  items: { type: 'string', format: 'binary' },
  description: 'Up to 10 images, 5 MB each (JPEG, PNG, GIF, WEBP, BMP)',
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

  @Get('my')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'List properties owned by the current user (all statuses)',
  })
  findMy(
    @Query() query: PropertyQueryDto,
    @Req() request: { user: { id: string; role: string } },
  ) {
    return this.propertiesService.findMyProperties(query, request.user.id);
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
