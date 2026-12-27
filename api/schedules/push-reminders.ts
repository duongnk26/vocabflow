import { handleSchedule } from '@vercel/schedules';
import { dispatchScheduledNotifications } from '../../server/push.js';

export const POST = handleSchedule(async (metadata) => {
  const result = await dispatchScheduledNotifications(new Date());
  console.log(
    `[schedule:${metadata.name}] exec=${metadata.executionId} skipped=${result.skipped} checked=${result.checked} sent=${result.sent} cleaned=${result.cleaned} failed=${result.failed}`
  );
});
