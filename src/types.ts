// Shared type declarations (no runtime code). Money is always integer cents.

interface SpliteasyConfig { supabaseUrl: string; supabaseAnonKey: string; }

interface Window {
  SPLITEASY_CONFIG?: SpliteasyConfig;
  supabase?: any; // @supabase/supabase-js, loaded from the CDN
  SpeechRecognition?: any;
  webkitSpeechRecognition?: any;
}

type Role = 'admin' | 'member';
type PageName = 'overview' | 'friends' | 'friend' | 'groups' | 'activity' | 'group';
type SplitMode = 'equal' | 'exact' | 'items';

interface Member { id: string; role: Role; }
interface Group { id: string; name: string; members: Member[]; }
interface Person { name: string; email: string; placeholder: boolean; }
interface Share { user_id: string; amount_cents: number; }

interface Expense {
  id: string;
  group_id: string;
  description: string;
  amount_cents: number;
  paid_by: string;
  expense_date: string; // YYYY-MM-DD
  receipt_path: string | null;
  created_at: string;
  shares: Share[];
}

interface ChatMessage { id: string; group_id: string; user_id: string; body: string; created_at: string; }

/** One line of a bill; prices are kept as typed (dollars) until saved. */
interface BillItem { name: string; price: string | number; who: Set<string>; }
interface BillState { items: BillItem[]; tax: string | number; tip: string | number; }

/** State of the Scan a bill screen. */
interface ScanState {
  gid: string;
  paidBy: string;
  desc: string;
  date: string;
  file: File | null;
  previewUrl: string;
  items: BillItem[];
  tax: string | number;
  tip: string | number;
  busy: boolean;
  stage: 'upload' | 'items';
}

/** What the ai-bill Edge Function returns. */
interface BillScanResult {
  merchant: string;
  date: string;
  items: { name: string; price: number }[];
  tax: number;
  tip: number;
  total: number;
}

/** A DOM event whose target we read freely (dataset, closest, ...). */
interface TargetEvent extends Event { target: any; key?: string; }
