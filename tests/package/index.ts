// Type-checks the built package as a consumer would import it, so `npm run build` must run first
import { persistReducer } from '@menardi/redux-persist';
import { PersistGate } from '@menardi/redux-persist/integration/react';

// @ts-expect-error Fails if the published types resolve to `any`
export const reducer: number = persistReducer;
// @ts-expect-error Fails if the published types resolve to `any`
export const gate: number = PersistGate;
