import { ServerEvents } from '@caesar/shared';
import { eventRoute, t } from '@server/utils/trpc';
import { addCategoryRoute } from './add-category';
import { deleteCategoryRoute } from './delete-category';
import { getCategoryRoute } from './get-category';
import { reorderCategoriesRoute } from './reorder-categories';
import { updateCategoryRoute } from './update-category';

export const categoriesRouter = t.router({
  add: addCategoryRoute,
  update: updateCategoryRoute,
  delete: deleteCategoryRoute,
  get: getCategoryRoute,
  reorder: reorderCategoriesRoute,
  onCreate: eventRoute(ServerEvents.CATEGORY_CREATE),
  onDelete: eventRoute(ServerEvents.CATEGORY_DELETE),
  onUpdate: eventRoute(ServerEvents.CATEGORY_UPDATE)
});
