/* Types for the plain-JS modules in public/js (api.js, store.js, uploader.js, imageprep.js, qrcode.js). They load before the app and live on window.LL. */
export interface ApiResult { kind: 'ok' | 'server_code' | 'network' | 'timeout' | 'non_json'; status: number; json: any; ms: number }
export interface UploaderItem { uid: string; kind: 'photo' | 'wish'; name: string; status: 'queued' | 'sending' | 'failed'; tries: number; error: string; size: number; code: string }
export interface UploaderSnapshot { items: UploaderItem[]; doneItems: { uid: string; kind: string; name: string }[]; total: number; done: number; queued: number; sending: number; failed: number; percent: number; offline: boolean; persistent: boolean }
export interface Uploader { snapshot(): UploaderSnapshot; stop(): void; add(files: any[], guestName: string): Promise<string[]>; addWish(name: string, msg: string, extra?: { website?: string }): Promise<string>; resume(): Promise<number>; remove(uid: string): Promise<boolean>; retryFailed(): void; idle(): Promise<UploaderSnapshot> }
export interface LLGlobal {
  api: { endpoint: string; session: { token: string; eventId: string }; setEndpoint(u: string): void; ping(): Promise<ApiResult>; post(p: object): Promise<ApiResult>; getEvent(id: string): Promise<ApiResult>; refreshSession(id: string): Promise<ApiResult>; classify(r: ApiResult): 'ok' | 'retry' | 'fatal'; message(r: ApiResult): string };
  store: { persistent: boolean; forEvent(id: string): Promise<any[]> };
  createUploader(cfg: { eventId: string; concurrency?: number; maxTries?: number; onChange?: (s: UploaderSnapshot) => void; isKnownFp?: (fp: string) => boolean; markFp?: (fp: string) => void }): Uploader;
  prepImage(file: File): Promise<{ bytes: ArrayBuffer; thumb: string; name: string; fp: string }>;
  newId(): string;
}
declare global { interface Window { LL: LLGlobal; LL_CONFIG?: { endpoint?: string }; qrcode: any; google?: any } }
