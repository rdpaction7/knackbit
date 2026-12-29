import type { Avatar as WinkfoldAvatarComponent } from '@winkfold/avatars';

type AvatarComponentType = typeof WinkfoldAvatarComponent;

let cachedAvatarComponent: AvatarComponentType | null = null;
let loadPromise: Promise<AvatarComponentType> | null = null;

export function getCachedWinkfoldAvatar(): AvatarComponentType | null {
  return cachedAvatarComponent;
}

/**
 * Loads @winkfold/avatars and its stylesheet once in an async chunk so the heavy
 * avatar art packs and 220 KB stylesheet never block first paint.
 */
export function loadWinkfoldAvatar(): Promise<AvatarComponentType> {
  if (cachedAvatarComponent) {
    return Promise.resolve(cachedAvatarComponent);
  }
  if (!loadPromise) {
    loadPromise = Promise.all([
      import('@winkfold/avatars/styles.css'),
      import('@winkfold/avatars'),
    ])
      .then(([, mod]) => {
        cachedAvatarComponent = mod.Avatar;
        return mod.Avatar;
      })
      .catch((err) => {
        loadPromise = null;
        throw err;
      });
  }
  return loadPromise;
}
