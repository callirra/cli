/** Public Callirra DTOs. */
export type JsonObject = Record<string, unknown>;
export type MediaType = 'image' | 'video' | 'audio';
export type Locale = 'en' | 'zh' | 'ja' | 'ko' | 'de' | 'fr' | 'es' | 'pt' | 'ru';
export interface PageQuery {
  take?: number | undefined;
  cursor?: string | number | undefined;
}
export interface WaitOptions {
  timeoutMs?: number | undefined;
  intervalMs?: number | undefined;
  signal?: AbortSignal | undefined;
}
export interface MediaReference {
  id: string;
  url: string;
  content_type: string;
  assetId?: string;
  owner?: string;
  collection_id?: string | null;
}
export interface ModelView {
  category?: 'image' | 'video' | 'tool';
  toolMedia?: 'video' | 'image';
  primary?: string;
  operations?: Array<{ key:string; params:JsonObject; inputBounds:JsonObject; maxPrompt:number; promptRequired:boolean; limits:JsonObject }>;
  id: string;
  object: string;
  owned_by: string;
  [field: string]: unknown;
}
export interface CapabilityCatalog extends JsonObject {
  object: 'capabilities';
  version: string;
  authentication: 'api_key';
  models: string;
  polish: { catalog: string; price: string; create: string; allowance: string };
  images: { create: string; quote: string };
  videos: { create: string; quote: string };
}
export type GenerationParameters = Record<string, string | number | boolean | string[]>;
export interface GenerationQuote { operation: string; credits: number; model?: string; }
export interface VideoRequest {
    model: string;
    prompt?: string | undefined;
    operation?: string | undefined;
    parameters?: GenerationParameters | undefined;
    mode?: 'text_to_video' | 'image_to_video' | 'video_to_video' | undefined;
    resolution?: string | undefined;
    duration?: number | undefined;
    duration_seconds?: number | undefined;
    aspect_ratio?: string | undefined;
    generate_audio?: boolean | undefined;
    frame_images?: string[] | undefined;
    input_references?: string[] | undefined;
    input_images?: string[] | undefined;
    input_videos?: string[] | undefined;
    audio_input?: string[] | undefined;
    seed?: number | undefined;
    seedance_mode?: string | undefined;
    kling_mode?: string | undefined;
    camera_fixed?: boolean | undefined;
    kling_orientation?: string | undefined;
    background_source?: string | undefined;
    output_format?: string | undefined;
    return_last_frame?: boolean | undefined;
    audio_setting?: string | undefined;
}

export interface VideoJob {
  id: string;
  status: string;
  credits_reserved?: string | null;
  content_url?: string | null;
  extra_media?: Array<{ url: string; kind: string }> | null;
  error_message?: string | null;
  error_code?: string | null;
  failure_subject?: string | null;
  failure_reason?: string | null;
}
export interface ImageRequest {
  operation?: string | undefined;
  parameters?: GenerationParameters | undefined;
  image_asset_ids?: string[] | undefined;
  model: string;
  prompt?: string | undefined;
  scene?: 'text-to-image' | 'image-to-image' | undefined;
  studio?:
    | {
        space?: 'tools' | 'studio' | 'image-studio' | undefined;
        template_id?: string | undefined;
        template_slug?: string | undefined;
        template_prompt?: string | undefined;
        text_language?: string | undefined;
      }
    | undefined;
  n?: number | undefined;
  /** Seedream 5.5 accepts a preset tier or aspect ratio. Use resolution for the preset tier. */
  size?: string | undefined;
  resolution?: string | undefined;
  quality?: string | undefined;
  aspect_ratio?: string | undefined;
  output_format?: 'png' | 'webp' | 'jpeg' | undefined;
  /** Seedream 5.5 requires Callirra URLs from the authenticated user's uploaded or generated images. */
  image_input?: string | string[] | undefined;
  /** Same reference source rules as image_input. */
  reference_images?: string[] | undefined;
  google_search?: boolean | undefined;
}
export interface ImageResponse {
  created?: number;
  request_id?: string;
  /** Final settled charge in public credits, when returned by the model. */
  credits_consumed?: number;
  data?: Array<{ url?: string; b64_json?: string; preview_url?: string }>;
  [field: string]: unknown;
}
export interface PolishAttachment {
  id: string;
  role?: string | undefined;
  mediaType?: MediaType | undefined;
  metadataOnly?: boolean | undefined;
}
export interface PolishContext {
  kind: MediaType;
  model: string;
  mode: string;
  prompt: string;
  settings?: JsonObject | undefined;
  assets?: PolishAttachment[] | undefined;
  referenceUrls?: string[] | undefined;
}
export interface PolishDraft {
  modelId: string;
  action: 'refine' | 'adapt';
  context: PolishContext;
  instruction?: string | undefined;
  locale?: Locale | undefined;
}
export interface PolishRequest extends PolishDraft {
  requestId: string;
  expectedCredits?: number | undefined;
  expectedPaidCredits?: number | undefined;
}
export interface PolishRun {
  id: string;
  requestId: string;
  sessionId: string;
  action: string;
  modelId: string;
  status: string;
  generationComplete: boolean;
  billingStatus: string;
  reply?: string;
  proposal?: { prompt: string; changes: string[]; explanation: string };
  mediaAnalysis?: string;
  errorCode?: string;
  streaming?: boolean;
  billingMode?: string;
  creditsQuoted?: number;
  allowanceCredits?: number;
  paidCredits?: number;
  creditsCharged?: number;
  creditsRequired?: number;
  createdAt: string;
  updatedAt: string;
}
export interface PolishAllowance {
  day: string;
  plan: string;
  limitCredits: number;
  usedCredits: number;
  remainingCredits: number;
  resetsAt: string;
}
export interface PolishQuote {
  credits: number;
  quota: PolishAllowance;
  allowanceCredits: number;
  paidCredits: number;
}
export type ImageJobStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
export interface ImageJob {
  id: string;
  requestId: string;
  model: string;
  scene: string;
  status: ImageJobStatus;
  imageCount: number;
  assetCount: number;
  creditsConsumed?: number;
  prompt: string | null;
  errorCode: string | null;
  failureReason: string | null;
  failureSubject: string | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
}
export interface ImageJobQuery {
  take?: number | undefined;
  skip?: number | undefined;
  status?: ImageJobStatus | undefined;
  model?: string | undefined;
  request_id?: string | undefined;
}
export interface Asset {
  id: string;
  media_type: MediaType;
  storage_type: string;
  kind: string | null;
  url: string | null;
  thumbnail_url: string | null;
  file_name: string | null;
  title: string | null;
  favorite: boolean;
  collection_id: string | null;
  prompt: string | null;
  model: string | null;
  status: string;
  created_at: string;
  space: string | null;
  studio: JsonObject | null;
}
export interface AssetQuery extends PageQuery {
  q?: string | undefined;
  space?: string | undefined;
  mediaType?: MediaType | undefined;
  kind?: string | undefined;
  source?: 'upload' | 'generated' | 'reference' | undefined;
  since_days?: number | undefined;
  favorite?: boolean | undefined;
  collection_id?: string | undefined;
  sort?: 'newest' | 'oldest' | undefined;
}
export interface AssetChange {
  title?: string | null | undefined;
  favorite?: boolean | undefined;
  collection_id?: string | null | undefined;
}
export interface AssetCreate {
  mediaType: MediaType;
  sourceUrl?: string | undefined;
  fileName?: string | undefined;
  prompt?: string | undefined;
  model?: string | undefined;
  storageId?: string | undefined;
  ext?: string | undefined;
  jobId?: string | undefined;
}
export interface AssetCollection {
  id: string;
  name: string;
  created_at: string;
  updated_at: string;
}
export type WorkflowNodeKind =
  | 'text'
  | 'asset'
  | 'image'
  | 'video'
  | 'text-transform'
  | 'image-resize'
  | 'video-trim'
  | 'video-resize'
  | 'video-frame'
  | 'audio-extract'
  | 'audio-trim'
  | 'audio-pad'
  | 'audio-mix'
  | 'video-join'
  | 'output';
export interface WorkflowNode {
  id: string;
  kind: WorkflowNodeKind;
  referenceAssetIds?: string[] | undefined;
  label?: string | undefined;
  position: { x: number; y: number };
  config: Record<string, string | number | boolean>;
}
export interface WorkflowEdge {
  id: string;
  source: string;
  sourcePort: string;
  target: string;
  targetPort: string;
}
export interface WorkflowGraph {
  version: 1;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  viewport?: { x: number; y: number; zoom: number } | undefined;
}
export interface WorkflowIssue {
  nodeId?: string;
  code: string;
  field?: string;
}
export interface WorkflowQuote {
  valid: boolean;
  issues: WorkflowIssue[];
  nodes: Array<{ nodeId: string; credits: number; estimated: boolean }>;
  credits: number;
  estimated: boolean;
  graphHash: string;
}
export interface WorkflowCatalog {
  version: 1;
  nodes: Array<{
    kind: WorkflowNodeKind;
    inputs: Array<{ id: string; type: string; required?: boolean }>;
    outputs: Array<{ id: string; type: string }>;
    fields: JsonObject[];
    defaults: Record<string, string | number | boolean>;
    modelConfigs?: JsonObject;
  }>;
  templates: Array<{ id: string; graph: WorkflowGraph }>;
  assistantModels: Array<{ id: string; name: string }>;
  defaultAssistantModelId: string;
}
export interface WorkflowProject {
  id: string;
  name: string;
  revision: number;
  graph: WorkflowGraph;
  createdAt: string;
  updatedAt: string;
}
export interface WorkflowOutput {
  type: 'text' | MediaType;
  text?: string;
  assetId?: string;
  url?: string;
  thumbnailUrl?: string;
  title?: string;
}
export interface WorkflowRun {
  id: string;
  projectId: string;
  status: string;
  steps: Array<{
    nodeId: string;
    status: string;
    outputs: WorkflowOutput[];
    credits: number;
    errorCode?: string | null;
  }>;
  credits: number;
  maximumCredits: number;
  createdAt: string;
  updatedAt: string;
  errorCode?: string | null;
  graph?: WorkflowGraph;
}
export interface WorkflowPlan {
  runId: string;
  status: string;
  reply: string;
  graph?: WorkflowGraph;
  issues?: WorkflowIssue[];
  credits?: number;
}
export interface WorkflowRunRequest {
  requestId: string;
  graphHash: string;
  maximumCredits: number;
  targetNodeId?: string | undefined;
}
export interface WorkflowPlanRequest {
  instruction: string;
  modelId: string;
  requestId: string;
  locale?: Locale | undefined;
}
