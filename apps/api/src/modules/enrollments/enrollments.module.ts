import { Module } from '@nestjs/common';
import { MikroOrmModule } from '@mikro-orm/nestjs';

import { ThrottlerEnforcementModule } from '#src/shared/throttler/throttler-enforcement.module.js';

import { Enrollment } from './entities/enrollment.entity.js';
import { Occupation } from './entities/occupation.entity.js';
import { EnrollmentStateMachine } from './services/enrollment-state-machine.service.js';
import { EnrollmentsService } from './services/enrollments.service.js';
import { EnrollmentsController } from './enrollments.controller.js';
import { EnrollmentAuthGuard } from './guards/enrollment-auth.guard.js';

@Module({
  controllers: [EnrollmentsController],
  providers: [EnrollmentStateMachine, EnrollmentsService, EnrollmentAuthGuard],
  imports: [MikroOrmModule.forFeature([Enrollment, Occupation]), ThrottlerEnforcementModule],
})
export class EnrollmentsModule {}
