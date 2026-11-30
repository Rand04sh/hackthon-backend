import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { PropertiesModule } from '../properties/properties.module.js';
<<<<<<< HEAD
import { Report, ReportSchema } from './schemas/report.schema.js';
import { ReportsController } from './reports.controller.js';
import { ReportsService } from './reports.service.js';
=======
import { ReportsController } from './reports.controller.js';
import { ReportsService } from './reports.service.js';
import { Report, ReportSchema } from './schemas/report.schema.js';
>>>>>>> main

@Module({
  imports: [
    MongooseModule.forFeature([{ name: Report.name, schema: ReportSchema }]),
    PropertiesModule,
  ],
  controllers: [ReportsController],
  providers: [ReportsService],
<<<<<<< HEAD
=======
  exports: [ReportsService],
>>>>>>> main
})
export class ReportsModule {}
