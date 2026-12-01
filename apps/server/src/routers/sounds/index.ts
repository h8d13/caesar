import { ServerEvents } from '@caesar/shared';
import { eventRoute, t } from '@server/utils/trpc';
import { addSoundRoute } from './add-sound';
import { deleteSoundRoute } from './delete-sound';
import { getSoundsRoute } from './get-sounds';
import { updateSoundRoute } from './update-sound';

export const soundsRouter = t.router({
  add: addSoundRoute,
  update: updateSoundRoute,
  delete: deleteSoundRoute,
  getAll: getSoundsRoute,
  onCreate: eventRoute(ServerEvents.SOUND_CREATE),
  onDelete: eventRoute(ServerEvents.SOUND_DELETE),
  onUpdate: eventRoute(ServerEvents.SOUND_UPDATE)
});
