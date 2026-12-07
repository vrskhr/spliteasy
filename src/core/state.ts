// Shared constants, the Supabase client and the app-wide state (plain globals; this is a classic script, not an ES module).
/** getElementById that returns `any` so form fields (.value, .files, ...) need no casts. */
const $ = (id: string): any => document.getElementById(id);
const RECEIPT_BUCKET = 'group-receipts';
const LEGACY_KEY = 'spliteasy-v1';
// US dollars only.
const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const config: Partial<SpliteasyConfig> = window.SPLITEASY_CONFIG || {};
const configured = Boolean(config.supabaseUrl && config.supabaseAnonKey && window.supabase?.createClient);
// Read what an email link put in the address bar before supabase-js removes it.
const linkParams = new URLSearchParams(location.hash.slice(1));
const openedFromResetLink = linkParams.get('type') === 'recovery';
let linkError = linkParams.get('error_description') ? 'That email link is invalid or has expired. Use “Forgot password?” to get a new one.' : '';
// Keep the user signed in: the session is stored in localStorage and refreshed automatically.
const client = configured ? window.supabase.createClient(config.supabaseUrl, config.supabaseAnonKey, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'spliteasy-auth' }
}) : null;

let me: { id: string; email?: string } | null = null;   // signed-in auth user
let groups: Group[] = [];
let people: Record<string, Person> = {};   // user id -> person
let expenses: Expense[] = [];   // all expenses in all my groups
let page: PageName = 'overview';
let groupId: string | null = null;    // open group when page === 'group'
let friendId: string | null = null;   // open friend when page === 'friend'
let invite = { groupId: null, url: '' };
let channel = null;
let authMode = 'signin';
let xMode: SplitMode = 'equal';
let toastTimeout: any, refreshTimer: any;
