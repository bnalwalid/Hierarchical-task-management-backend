import { Module } from '@nestjs/common';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';
import { NotificationBatchService } from './notification-batch.service';
import { ActivityEventsListener } from './activity-events.listener';

@Module({
  controllers: [NotificationsController],
  providers: [NotificationsService, NotificationBatchService, ActivityEventsListener],
})
export class NotificationsModule {}
