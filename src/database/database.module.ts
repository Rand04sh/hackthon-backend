import { Logger, Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { MongooseModule, MongooseModuleOptions } from '@nestjs/mongoose';
import { IndexesInitializer } from './indexes.initializer.js';

@Module({
  imports: [
    MongooseModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService): MongooseModuleOptions => {
        const uri = config.get<string>('mongodb.uri');
        if (!uri) {
          throw new Error(
            'MONGODB_URI is not set. Copy .env.example to .env and configure it.',
          );
        }

        const logger = new Logger('MongoDB');

        return {
          uri,
          autoIndex: false,
          connectionFactory: (connection) => {
            connection.on('connected', () =>
              logger.log(`Connected to MongoDB (${connection.name})`),
            );
            connection.on('disconnected', () =>
              logger.warn('Disconnected from MongoDB'),
            );
            connection.on('error', (error: Error) =>
              logger.error(`MongoDB connection error: ${error.message}`),
            );
            return connection;
          },
        };
      },
    }),
  ],
  providers: [IndexesInitializer],
})
export class DatabaseModule {}
