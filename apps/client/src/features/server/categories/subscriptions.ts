import { getTRPCClient } from '@/lib/trpc';
import { onEvent, unsubscribeAll } from '../on-event';
import { addCategory, removeCategory, updateCategory } from './actions';

const subscribeToCategories = () => {
    const { categories } = getTRPCClient();

    return unsubscribeAll(
        onEvent('categories.onCreate', categories.onCreate, addCategory),
        onEvent('categories.onDelete', categories.onDelete, removeCategory),
        onEvent('categories.onUpdate', categories.onUpdate, (category) =>
            updateCategory(category.id, category)
        )
    );
};

export { subscribeToCategories };
