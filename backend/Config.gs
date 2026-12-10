/** LOUD LEMONS backend - Phase 2 (fixed). Config.gs: constants only. No secrets live in code. */
var APP_VERSION = 'phase3-1';
var MASTER_FOLDER_NAME = 'LOUD LEMONS';
var THUMBS_FOLDER_NAME = '_thumbnails';
var DB_NAME = 'LOUD LEMONS Database';

var MAX_PHOTO_BYTES = 4 * 1024 * 1024;           // per photo, after phone compression
var MAX_THUMB_BYTES = 120 * 1024;                // per thumbnail
var MAX_REQUEST_CHARS = 7 * 1024 * 1024;         // whole request body
var MAX_IMAGE_PIXELS = 64 * 1000 * 1000;         // width x height ceiling read from the JPEG header
var ACCOUNT_STORAGE_LIMIT_BYTES = 1024 * 1024 * 1024 * 1024;
var MAX_NEW_WORKSPACES_PER_DAY = 25;
var DEFAULT_UPLOAD_LIMIT = 150;
var MAX_UPLOAD_LIMIT = 5000;
var MAX_WISHES_PER_EVENT = 2000;
var GALLERY_PAGE_SIZE = 12;
var TOKEN_TTL_SEC = 6 * 60 * 60;                 // admin session: 6 h (CacheService maximum)
var EVENT_CACHE_SEC = 60;
var TZ_OFFSET = '+05:30';                        // India: event expiry is end of that day, IST
var LIM = { name: 60, message: 500, title: 80, couple: 80, filename: 80 };

/* ---- secrets: lengths ---- */
var GALLERY_KEY_HEX = 32;                        // 32 hex characters = 128 bits
var LOGIN_HASH_ROUNDS = 300;                     // passphrase is 96 random bits, so rounds only add a little cost per guess
var GUESS_WINDOW_SEC = 10 * 60;                  // how long wrong-guess counters are remembered
var GUESS_DELAY_STEP_MS = 100;                   // each recent wrong guess adds this much waiting ...
var GUESS_DELAY_MAX_MS = 1000;                   // ... up to this cap (correct answers are never delayed or blocked)
var GUESS_SLEEP_COUNT = 30;                      // after this many recent wrong guesses we stop sleeping: a flood must not tie up Apps Script's limited parallel runs

/* ---- guest abuse limits (Apps Script cannot see a visitor's IP, so limits are per event and per guest session) ---- */
var SESSION_TTL_SEC = 24 * 60 * 60;              // a guest "session ticket" is valid for a day
var SESSION_MAX_PHOTOS = 200;                    // photos one session ticket may add
var SESSION_MAX_WISHES = 5;                      // wishes one session ticket may add
var EVENT_PHOTOS_PER_MIN = 120;                  // all guests together, per event, per minute
var EVENT_WISHES_PER_MIN = 30;

var EVENT_COLS  = ['eventId','title','coupleNames','eventDate','status','expiresAt','folderId','thumbsFolderId','uploadLimit','theme','coupleEmail','shared','galleryKeyHash','createdAt','updatedAt','ownerEmail','storageMode'];
var ACCOUNT_COLS = ['email','folderId','thumbsFolderId','createdAt','usedBytes','storageMode'];
var STORAGE_RESERVATION_COLS = ['email','eventId','uploadId','bytes','createdAt'];
var UPLOAD_COLS = ['uploadId','eventId','fileId','thumbId','originalName','guestName','uploadedAt','bytes','status'];
var WISH_COLS   = ['wishId','eventId','guestName','message','createdAt'];
var LOG_COLS    = ['ts','actor','action','eventId','detail'];
var TABS = { Events: EVENT_COLS, Accounts: ACCOUNT_COLS, StorageReservations: STORAGE_RESERVATION_COLS, Uploads: UPLOAD_COLS, Wishes: WISH_COLS, ActivityLog: LOG_COLS };

function props_() { return PropertiesService.getScriptProperties(); }
function cache_() { return CacheService.getScriptCache(); }
