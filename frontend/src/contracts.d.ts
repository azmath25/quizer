type Appearance = { theme?: 'light' | 'dark' | 'system'; textScale?: number }
type Session = {
  epoch: number
  authResolved: boolean
  roleResolved: boolean
  accountStatus: string
  user: { uid: string; emailVerified: boolean; displayName?: string } | null
  profile: { displayName: string; preferences?: Appearance } | null
  capabilities: { teach: boolean; admin: boolean; ai?: boolean; resultAi?: boolean }
}
type Quiz = {
  id: string
  quizId?: string
  subject?: string
  title: string
  description?: string
  publishedRevisionId?: string
  lifecycle?: string
  accessMode?: string
  ownerDisplayName?: string
  durationSeconds?: number
  questionCount?: number
  totalPoints?: number
}
type Attempt = {
  id: string
  attemptId: string
  quizTitle: string
  startedAt: string
  gradeState: string
  status: string
  ordinal: number
  attemptKind?: string
  studentDisplayName?: string
  studentEmail?: string
  pending: number
  totals?: { score: number | null; possible: number; pending?: number }
  scoreVisible?: boolean
}
type Summary = { attempts?: Attempt[]; myQuizzes?: Quiz[]; publicQuizzes?: Quiz[]; marking?: Attempt[] }
type Application = {
  quizId: string
  quizTitle: string
  requestedAt: string
  updatedAt: string
  accessStatus: string
  displayName: string
  uid: string
  requestMessage?: string
  decisionReason?: string
}
type Update = { id: string; title: string; createdAt: string; readAt?: string; quizId?: string }
type Batch<T> = { items: T[]; nextCursor?: string }
interface Window {
  mathQuizMathJaxReady?: Promise<unknown>
  MathJax?: { startup?: { promise?: Promise<unknown> } }
}
declare module '@app/firebase-client.js' {
  export function getSession(): Session
  export function watchSession(fn: (s: Session) => void): () => void
  export function loginWithEmail(email: string, password: string): Promise<unknown>
  export function loginWithGoogle(): Promise<unknown>
  export function createAccount(name: string, email: string, password: string): Promise<unknown>
  export function resetPassword(email: string): Promise<unknown>
  export function errorMessage(err: unknown): string
}
declare module '@app/services/api.js' {
  export function api<T>(action: string, data: object): Promise<T>
  export function apiSWR<T>(action: string, data: object, paint: (result: T) => void): Promise<T>
}
declare module '@app/core/router.js' {
  export function go(href: string, opts?: { replace: boolean }): Promise<void>
  export function onLeave(cb: () => void): void
}
declare module '@app/core/navigation.js' {
  export function safeReturnURL(value: string | null): string
}
declare module '@app/components/ui.js' {
  export function date(val: string): string
  export function duration(val?: number): string
  export function points(val?: number): string
}
declare module '@app/components/assistant.js?v=19' {
  export function mountAssistant(s: Session): void
}
declare module '@app/components/job-list.js' {
  export function mountJobs(root: HTMLElement, opts: { valid: () => boolean }): Promise<() => void>
}
declare module '@app/services/mimo-chat.js' {
  export function canUseMimoTeacherChat(): boolean
}
declare module '@app/components/math-content.js' {
  export function latexHTML(text: string, images: Record<string, string>): string
}
declare module '@app/core/navigation.js' {
  export function loginURL(): string
}
declare module '@controller/quiz' {
  export function mount(
    root: HTMLElement,
    session: Session,
    view: ReturnType<typeof import('./quiz').player>,
  ): Promise<void>
}
declare module '@controller/quiz-editor' {
  export function mount(
    root: HTMLElement,
    view: ReturnType<typeof import('./quiz-editor').editor>,
  ): Promise<void>
}
declare module '@controller/ai-studio' {
  export function activate(view: typeof import('./ai-studio').studio, session: Session, host: HTMLElement): void
}
declare module '@controller/profile' {
  export function mount(root: HTMLElement, session: Session): Promise<void>
}
declare module '@controller/problem-edit' {
  export function mount(
    root: HTMLElement,
    session: Session,
    ui: ReturnType<typeof import('./problem-edit').problemView>,
  ): Promise<void>
}
declare module '@controller/admin' {
  export function mount(
    root: HTMLElement,
    session: Session,
    ui: ReturnType<typeof import('./admin').adminView>,
  ): Promise<void>
}
declare module '@controller/problems' {
  export function mount(
    root: HTMLElement,
    session: Session,
    ui: ReturnType<typeof import('./problems').bankView>,
  ): Promise<void>
}
declare module '@controller/results' {
  export function mount(
    root: HTMLElement,
    session: Session,
    ui: ReturnType<typeof import('./results').resultView>,
  ): Promise<void>
}
declare module '@controller/quiz-manage' {
  export function mount(
    root: HTMLElement,
    session: Session,
    ui: ReturnType<typeof import('./quiz-manage').manageView>,
  ): Promise<void>
}

declare module '*.html?raw' { const markup: string; export default markup }
