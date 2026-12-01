// Postgres columns are snake_case; the React app (and the old Mongo API) use camelCase.
// Aliasing in SQL means rows come back already in the API shape, with no JS mapping step.
// Shared by the catalog routes, the cart/wishlist routes and the AI assistant.
export const PRODUCT_COLS = `
  product_id as "productId", name, category, sub_category as "subCategory", brand, description,
  price, rating, reviews, stock, emoji, tags, specs`;