/** Les vignettes d'encre du kit de la DA (`/img/t1.webp` … `t6.webp`), pour les actualités et événements sans image. */
const INK_THUMBS = 6;
export const inkThumb = (index: number) => `/img/t${(index % INK_THUMBS) + 1}.webp`;
