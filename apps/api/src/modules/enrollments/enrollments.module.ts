import { Module } from '@nestjs/common';
import { MikroOrmModule } from '@mikro-orm/nestjs';

import { ThrottlerEnforcementModule } from '#src/shared/throttler/throttler-enforcement.module.js';
import { VideoStorageModule } from '#src/shared/video-storage/video-storage.module.js';

import { Enrollment } from './entities/enrollment.entity.js';
import { EnrollmentVideoChallenge } from './entities/enrollment-video-challenge.entity.js';
import { EnrollmentVideoUploadIntent } from './entities/enrollment-video-upload-intent.entity.js';
import { Occupation } from './entities/occupation.entity.js';
import { EnrollmentStateMachine } from './services/enrollment-state-machine.service.js';
import { EnrollmentsService } from './services/enrollments.service.js';
import { EnrollmentVideoService } from './services/enrollment-video.service.js';
import { EnrollmentVideoFinalizationService } from './services/enrollment-video-finalization.service.js';
import { EnrollmentsController } from './enrollments.controller.js';
import { EnrollmentAuthGuard } from './guards/enrollment-auth.guard.js';

@Module({
  controllers: [EnrollmentsController],
  providers: [
    EnrollmentStateMachine,
    EnrollmentsService,
    EnrollmentVideoService,
    EnrollmentVideoFinalizationService,
    EnrollmentAuthGuard,
  ],
  imports: [
    MikroOrmModule.forFeature([
      Enrollment,
      EnrollmentVideoChallenge,
      EnrollmentVideoUploadIntent,
      Occupation,
    ]),
    ThrottlerEnforcementModule,
    VideoStorageModule,
  ],
})
export class EnrollmentsModule {}
