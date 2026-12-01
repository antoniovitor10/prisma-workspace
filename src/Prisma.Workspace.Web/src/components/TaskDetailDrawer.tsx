import * as Dialog from '@radix-ui/react-dialog';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Archive,
  ArrowRight,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  ClipboardList,
  Clock3,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileText,
  FileUp,
  FolderKanban,
  GitBranch,
  Link2,
  ListChecks,
  LoaderCircle,
  MessageSquareText,
  Paperclip,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Search,
  Send,
  SlidersHorizontal,
  Tags as TagsIcon,
  Timer,
  Trash2,
  UserPlus,
  UserRound,
  UsersRound,
  X,
} from 'lucide-react';
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent, type KeyboardEvent, type WheelEvent } from 'react';
import styled from 'styled-components';
import { TaskChecklistPanel } from '../features/task/TaskChecklistPanel';
import { DependencyAutocomplete } from '../features/task/DependencyAutocomplete';
import { TaskFeed } from '../features/task/TaskFeed';
import { TaskTimeline } from '../features/task/TaskTimeline';
import { TaskTaxonomyPanel } from '../features/task/TaskTaxonomyPanel';
import { TaskTimePanel } from '../features/task/TaskTimePanel';
import { TaskWikiPages } from '../features/task/TaskWikiPages';
import { previewMode } from '../preview';
import { api } from '../services/api';
import type { BacklogItem, WorkItemCustomField, WorkItemDetails } from '../types/scrum';
import { linkTypeNames, originNames } from '../types/scrum';
import { WorkItemKind, allowedChildKinds, kindDisplayOrder, kindMeta, workItemKinds } from '../features/workItems/workItemKinds';
import { ControlScope, DetailBlock, DetailPair, Field, FieldWithError, FormGrid, MoreFields } from './DetailBlock';
import { WorkItemKindSelector } from './WorkItemKindSelector';
import { formatHours } from '../utils/formatHours';
import { userDisplayLabel } from '../utils/userDisplayName';
import { RichTaskDescriptionEditor } from './RichTaskDescriptionEditor';
import { TaskGitTab } from '../features/method-git/TaskGitTab';
import { useTaskGit } from '../features/method-git/taskGit';
import { ActionButton } from './ActionButton';
import { useMethodDocumentTabs } from '../features/method-docs/useMethodDocuments';
import { EditGate } from '../features/access/EditGate';
import { fullProjectAccess, useProjectAccess } from '../features/access/useAccess';

// O markdown (react-markdown + remark-gfm) só carrega quando uma aba de documento do método abre.
const MethodDocumentTab = lazy(() => import('../features/method-docs/MethodDocumentTab').then(module => ({ default: module.MethodDocumentTab })));

interface StageOption {
  id: string;
  name: string;
  workflowStatusId?: string;
  statusName?: string;
  statusColor?: string;
}
interface AssignableUser { id: string; displayName?: string; email?: string; userName?: string; }
interface Attachment { id: string; fileName: string; fileSize?: number; mimeType?: string; createdAt: string; }
interface ProjectOption { id: string; teams: Array<{id: string; name: string}>; }

interface Draft {
  title: string;
  description: string;
  kind: number;
  stageId: string;
  priority: number;
  responsibleId: string;
  teamId: string;
  origin: number;
  requesterId: string;
  requesterName: string;
  requesterEmail: string;
  startDate: string;
  dueDate: string;
  estimatedHours: string;
  remainingHours: string;
  points: string;
  acceptanceCriteria: string;
}

const Overlay = styled(Dialog.Overlay)`
  position:fixed;inset:0;z-index:40;
  background:${({theme})=>`color-mix(in srgb, ${theme.color.neutral[900]} 40%, transparent)`};
`;
/* centered modal — wide, max 94vh height, internal scroll */
const Sheet = styled(Dialog.Content)`
  position:fixed;
  left:50%;top:50%;
  transform:translate(-50%,-50%);
  z-index:41;
  width:min(1200px,95vw);
  max-height:94vh;
  display:flex;flex-direction:column;
  border-radius:${({theme})=>theme.radius.card};
  background:${({theme})=>theme.color.surface};
  box-shadow:${({theme})=>theme.shadow.lg};
  outline:none;
  overflow:hidden;
  @media(max-width:640px){
    inset:auto 0 0 0;left:0;top:auto;
    transform:none;
    width:100%;max-height:96vh;
    border-radius:${({theme})=>theme.radius.card} ${({theme})=>theme.radius.card} 0 0;
  }
  &:has([data-description-expanded=true]){
    inset:0;transform:none;width:100vw;height:100dvh;max-height:100dvh;border-radius:0;
    >header,>[role=alert]{display:none;}
  }
`;
const Header = styled.header`flex:0 0 auto;display:flex;align-items:center;justify-content:space-between;min-height:56px;padding:0 22px;border-bottom:1px solid ${({theme})=>theme.color.border};background:${({theme})=>theme.color.surface};`;
const HeaderGroup = styled.div`display:flex;align-items:center;gap:9px;color:${({theme})=>theme.color.textMutedAccessible};font-size:13px;font-weight:600;svg{flex:0 0 auto;}.kind{display:inline-flex;align-items:center;gap:9px;white-space:nowrap;}@media(max-width:600px){.kind{display:none;}}`;
const AssigneeWrap = styled.div`position:relative;`;
/* chip do header: botao que abre o popover de responsaveis */
const HeaderAssignee = styled.button`
  display:inline-flex;align-items:center;gap:6px;min-height:34px;padding:0 8px 0 4px;
  border:1px solid ${({theme})=>theme.color.border};border-radius:${({theme})=>theme.radius.pill};
  background:${({theme})=>theme.color.neutral[50]};color:${({theme})=>theme.color.textMuted};cursor:pointer;
  &:hover,&[aria-expanded="true"]{border-color:${({theme})=>theme.color.accentBlue};background:${({theme})=>theme.color.surface};}
  >span.count{color:${({theme})=>theme.color.text};font-size:12.5px;font-weight:700;white-space:nowrap;}
`;
const AvatarStack = styled.span`display:inline-flex;align-items:center;>span{box-shadow:0 0 0 2px ${({theme})=>theme.color.surface};}>span+span{margin-left:-8px;}`;
const AssigneePopover = styled.div`
  position:absolute;right:0;top:calc(100% + 6px);z-index:5;width:min(320px,calc(100vw - 32px));
  display:grid;gap:8px;padding:12px;
  border:1px solid ${({theme})=>theme.color.border};border-radius:${({theme})=>theme.radius.lg};
  background:${({theme})=>theme.color.surface};box-shadow:${({theme})=>theme.shadow.lg};
  text-align:left;
`;
const PopoverTitle = styled.p`display:flex;align-items:center;justify-content:space-between;color:${({theme})=>theme.color.text};font-size:13.5px;font-weight:700;small{color:${({theme})=>theme.color.textMutedAccessible};font-size:12.5px;font-weight:500;}`;
const PopoverList = styled.div<{ $scroll?:boolean }>`display:grid;gap:2px;${({$scroll})=>$scroll?'max-height:220px;overflow-y:auto;':''}`;
const PopoverRow = styled.div`display:flex;align-items:center;gap:8px;min-height:36px;padding:2px 4px;border-radius:${({theme})=>theme.radius.md};color:${({theme})=>theme.color.text};font-size:13px;font-weight:600;>span.name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}`;
const PopoverOption = styled.button`display:flex;width:100%;align-items:center;gap:8px;min-height:36px;padding:2px 6px;border-radius:${({theme})=>theme.radius.md};color:${({theme})=>theme.color.text};font-size:13px;font-weight:600;text-align:left;>span.name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}>svg{color:${({theme})=>theme.color.textMuted};}&:hover{background:${({theme})=>theme.color.neutral[50]};}&:disabled{opacity:.5;}`;
const PopoverSearch = styled.label`display:flex;align-items:center;gap:6px;min-height:34px;padding:0 8px;border:1px solid ${({theme})=>theme.color.border};border-radius:${({theme})=>theme.radius.md};color:${({theme})=>theme.color.textMuted};input{flex:1;min-width:0;border:0;background:transparent;color:${({theme})=>theme.color.text};font:inherit;font-size:13px;outline:none;}&:focus-within{border-color:${({theme})=>theme.color.accentBlue};}`;
const SaveState = styled.span<{ $error?: boolean }>`display:inline-flex;align-items:center;gap:4px;color:${({theme,$error})=>$error?theme.color.danger:theme.color.success};font-size:12px;`;
const IconButton = styled.button<{ $danger?: boolean }>`display:grid;width:32px;height:32px;place-items:center;border-radius:${({theme})=>theme.radius.md};color:${({theme,$danger})=>$danger?theme.color.danger:theme.color.textMuted};&:hover{background:${({theme})=>theme.color.neutral[100]};}`;
const Close = styled(Dialog.Close)`display:grid;width:34px;height:34px;place-items:center;border-radius:${({theme})=>theme.radius.md};color:${({theme})=>theme.color.textMuted};&:hover{background:${({theme})=>theme.color.neutral[100]};}`;
/* scrollable body — fills remaining modal height. `position:relative` prende aqui os textos só para leitor de tela: sem isso
   eles contavam na altura do Sheet, que rolava sozinho e escondia o cabeçalho. */
const Body = styled.div`position:relative;flex:1;min-height:0;display:flex;flex-direction:column;overflow-y:auto;padding:20px 26px 0;>*{flex:0 0 auto;}@media(max-width:600px){padding:16px 16px 0;}&:has([data-description-expanded=true]){padding:0;overflow:hidden;>*:not(:has([data-description-expanded=true])){display:none;}}`;
/* fundo da aba: os blocos se destacam dele */
const TabPanel = styled.div`flex:1 0 auto;display:grid;align-content:start;gap:18px;margin:0 -26px;padding:20px 26px 32px;background:${({theme})=>theme.color.bg};@media(max-width:600px){gap:14px;margin:0 -16px;padding:14px 12px 28px;}&:has([data-description-expanded=true]){margin:0;padding:0;>*:not(:has([data-description-expanded=true])){display:none;}>section{border:0;padding:0;>h2{display:none;}}}`;
const Tabs = styled.nav`position:sticky;top:-20px;z-index:2;flex:0 0 auto;display:flex;gap:4px;overflow-x:auto;margin:14px -26px 0;padding:0 18px;border-bottom:1px solid ${({theme})=>theme.color.border};background:${({theme})=>theme.color.surface};@media(max-width:600px){margin-left:-16px;margin-right:-16px;padding:0 8px;top:-16px;}`;
const Tab = styled.button<{ $active:boolean }>`flex:0 0 auto;min-height:44px;padding:0 10px;border-bottom:2px solid ${({theme,$active})=>$active?theme.color.brandAccessible:'transparent'};color:${({theme,$active})=>$active?theme.color.brandAccessible:theme.color.textMutedAccessible};font-size:13.5px;font-weight:${({$active})=>$active?700:500};&:hover{color:${({theme})=>theme.color.text};}&:focus-visible{outline-offset:-3px;}`;
const TypeLine = styled.div`display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;margin-bottom:8px;`;
// Cada tipo tem cor propria (ver workItemKinds.ts): antes eram tres cores para dez tipos.
const TypeBadge = styled.span<{ $kind:number }>`display:inline-flex;align-items:center;min-height:23px;padding:0 8px;border-radius:${({theme})=>theme.radius.sm};background:${({$kind})=>kindMeta($kind).color};color:white;font-size:12px;font-weight:700;`;
/* Contexto que vale para todas as abas; prioridade e sprint já são campos dos blocos. */
const ItemFact = styled.span`color:${({theme})=>theme.color.textMutedAccessible};font-size:13px;font-weight:500;`;
const OriginBadge = styled.span<{ $external?:boolean }>`display:inline-flex;align-items:center;gap:4px;padding:4px 7px;border-radius:999px;background:${({theme,$external})=>`color-mix(in srgb, ${$external?theme.color.warning:theme.color.neutral[400]} 14%, ${theme.color.surface})`};color:${({theme})=>theme.color.text};font-size:12px;font-weight:600;`;
const ItemCode = styled.span`color:${({theme})=>theme.color.textMutedAccessible};font-size:13px;font-weight:600;`;
/* titulo: duplo clique ou o botao com lapis abrem a edicao inline */
const TitleRow = styled.div`display:flex;align-items:flex-start;gap:8px;`;
const EditTitle = styled.button`display:grid;flex:0 0 auto;width:34px;height:34px;place-items:center;border-radius:${({theme})=>theme.radius.md};color:${({theme})=>theme.color.textMutedAccessible};&:hover{background:${({theme})=>theme.color.neutral[100]};color:${({theme})=>theme.color.text};}@media(max-width:600px){width:44px;height:44px;margin-top:-6px;}`;
const Title = styled(Dialog.Title)`min-width:0;margin:0 0 0 -6px;padding:2px 6px;border-radius:${({theme})=>theme.radius.md};color:${({theme})=>theme.color.text};font-family:${({theme})=>theme.font.display};font-size:clamp(20px,2.4vw,25px);font-weight:700;line-height:1.25;overflow-wrap:anywhere;cursor:text;&:hover{background:${({theme})=>theme.color.neutral[50]};}`;
const TitleInput = styled.input`display:block;width:calc(100% + 12px);margin:0 -6px;padding:2px 6px;border:1px solid ${({theme})=>theme.color.accentBlue};border-radius:${({theme})=>theme.radius.md};background:${({theme})=>theme.color.surface};color:${({theme})=>theme.color.text};font-family:${({theme})=>theme.font.display};font-size:clamp(20px,2.4vw,25px);font-weight:700;line-height:1.25;outline:none;box-shadow:0 0 0 2px color-mix(in srgb, ${({theme})=>theme.color.accentBlue} 12%, transparent);`;
const Button = styled.button<{ $secondary?:boolean; $danger?:boolean }>`display:inline-flex;min-height:34px;align-items:center;justify-content:center;gap:6px;padding:0 11px;border:1px solid ${({theme,$danger,$secondary})=>$danger?theme.color.danger:$secondary?theme.color.border:'transparent'};border-radius:${({theme})=>theme.radius.md};background:${({theme,$danger,$secondary})=>$danger?'transparent':$secondary?theme.color.surface:theme.color.brand};color:${({theme,$danger,$secondary})=>$danger?theme.color.danger:$secondary?theme.color.text:theme.color.onBrand};font-size:13px;font-weight:600;&:disabled{opacity:.5;}`;
const TransferPanel = styled.details`
  border:1px solid ${({theme})=>theme.color.border};border-radius:${({theme})=>theme.radius.lg};
  background:${({theme})=>theme.color.surface};overflow:hidden;transition:border-color .15s ease,box-shadow .15s ease;
  &[open]{border-color:color-mix(in srgb, ${({theme})=>theme.color.accentBlue} 40%, ${({theme})=>theme.color.border});box-shadow:${({theme})=>theme.shadow.sm};}
  &[open] summary .transfer-chevron{transform:rotate(180deg);}
`;
const TransferSummary = styled.summary`
  display:flex;min-height:54px;align-items:center;justify-content:space-between;gap:12px;padding:10px 14px;
  cursor:pointer;list-style:none;user-select:none;
  &::-webkit-details-marker{display:none;}
  &:focus-visible{outline:2px solid ${({theme})=>theme.color.accentBlue};outline-offset:-2px;}
  >span:first-child{display:flex;min-width:0;align-items:center;gap:10px;}
  .transfer-icon{display:grid;width:32px;height:32px;flex:0 0 auto;place-items:center;border-radius:${({theme})=>theme.radius.md};color:${({theme})=>theme.color.textMutedAccessible};}
  strong{display:block;color:${({theme})=>theme.color.text};font-size:13.5px;font-weight:600;}
  small{display:block;margin-top:2px;color:${({theme})=>theme.color.textMuted};font-size:12px;font-weight:500;}
  .transfer-chevron{flex:0 0 auto;color:${({theme})=>theme.color.textMuted};transition:transform .15s ease;}
`;
const TransferContent = styled.div`display:grid;gap:14px;padding:14px;`;
const TransferRoute = styled.div`
  display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);align-items:center;gap:10px;
  padding:10px 12px;border-radius:${({theme})=>theme.radius.md};background:${({theme})=>theme.color.neutral[50]};
  div{min-width:0;}small{display:block;color:${({theme})=>theme.color.textMutedAccessible};font-size:12px;font-weight:500;}strong{display:block;margin-top:2px;overflow:hidden;color:${({theme})=>theme.color.text};font-size:13px;text-overflow:ellipsis;white-space:nowrap;}svg{color:${({theme})=>theme.color.textMuted};}
  @media(max-width:520px){grid-template-columns:1fr;svg{transform:rotate(90deg);justify-self:center;}}
`;
const TransferFooter = styled.div`display:flex;align-items:center;justify-content:space-between;gap:12px;small{max-width:520px;color:${({theme})=>theme.color.textMuted};font-size:11.5px;line-height:1.4;}@media(max-width:560px){align-items:stretch;flex-direction:column;button{width:100%;}}`;
const TransferNotice = styled.p`margin:0;padding:9px 11px;border-radius:${({theme})=>theme.radius.md};background:color-mix(in srgb, ${({theme})=>theme.color.success} 10%, transparent);color:${({theme})=>theme.color.success};font-size:12.5px;font-weight:750;`;
const InlineForm = styled(ControlScope).attrs({as:'form'})`display:flex;position:relative;flex-wrap:wrap;gap:12px;align-items:flex-end;margin-top:14px;>input{flex:1 1 220px;width:auto;min-width:min(220px,100%);}>select{flex:0 1 260px;}.kind-selector{position:relative;z-index:1;flex:0 1 160px;min-width:150px;select:not([multiple]){padding-left:36px;}}>button{flex:0 0 auto;max-width:100%;min-height:44px;}@media(max-width:560px){> *,>input,>select,>button,.kind-selector{flex:1 1 100%;min-width:0;}}`;
const List = styled.div`display:grid;border:1px solid ${({theme})=>theme.color.border};border-radius:${({theme})=>theme.radius.lg};overflow:hidden;`;
const Row = styled.div`display:grid;grid-template-columns:minmax(0,1fr) auto;gap:9px;align-items:center;min-height:48px;padding:8px 11px;border-bottom:1px solid ${({theme})=>theme.color.neutral[100]};&:last-child{border-bottom:0;}strong{display:block;font-size:13.5px;}small{display:block;margin-top:2px;color:${({theme})=>theme.color.textMuted};font-size:12px;}`;
const AvatarRow = styled.div`display:flex;flex-wrap:wrap;gap:7px;align-items:center;`;
const Person = styled.span`display:inline-flex;align-items:center;gap:6px;padding:5px 7px;border:1px solid ${({theme})=>theme.color.border};border-radius:999px;color:${({theme})=>theme.color.text};font-size:13px;button{display:grid;place-items:center;color:${({theme})=>theme.color.textMuted};}`;
const PrimaryLabel = styled.small`padding:2px 5px;border-radius:999px;background:${({theme})=>theme.color.neutral[100]};color:${({theme})=>theme.color.textMuted};font-size:11.5px;font-weight:600;`;
const SectionHelp = styled.p`margin:-8px 0 14px;color:${({theme})=>theme.color.textMutedAccessible};font-size:13px;line-height:1.45;`;
const ActionFeedback = styled.p`margin:8px 0 0;color:${({theme})=>theme.color.success};font-size:12.5px;font-weight:700;`;
const Avatar = styled.span`display:grid;width:24px;height:24px;place-items:center;border-radius:999px;background:${({theme})=>theme.color.brand};color:white;font-size:11px;font-weight:800;`;
const Empty = styled.p`padding:14px;color:${({theme})=>theme.color.textMuted};font-size:13px;text-align:center;`;
const ActionBar = styled.div`display:flex;flex-wrap:wrap;gap:8px;`;
const AuditLine = styled.div`display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 10px;color:${({theme})=>theme.color.textMutedAccessible};font-size:12.5px;h2{font-size:12.5px;font-weight:600;}span+span::before{content:'·';margin-right:10px;}`;
const BlockFooter = styled.div`display:flex;justify-content:flex-end;margin-top:16px;`;
const Progress = styled.div`display:grid;min-height:230px;place-items:center;color:${({theme})=>theme.color.textMuted};font-size:13.5px;`;
const ErrorBox = styled.div.attrs({role:'alert'})`margin-top:12px;padding:12px 14px;border:1px solid color-mix(in srgb, ${({theme})=>theme.color.danger} 50%, ${({theme})=>theme.color.surface});border-radius:${({theme})=>theme.radius.md};background:color-mix(in srgb, ${({theme})=>theme.color.danger} 10%, ${({theme})=>theme.color.surface});color:${({theme})=>theme.color.text};font-size:13px;line-height:1.5;`;
const TaskError = styled(ErrorBox)`flex:0 0 auto;margin:12px 22px 0;`;
const VisibilityNote = styled.p`margin-bottom:9px;padding:9px 11px;border-radius:${({theme})=>theme.radius.md};background:${({theme})=>theme.color.neutral[50]};color:${({theme})=>theme.color.textMuted};font-size:13px;line-height:1.5;`;
const PublicConversation = styled.div`display:grid;gap:7px;max-height:250px;overflow:auto;margin-bottom:9px;`;
const PublicMessage = styled.article<{ $requester?:boolean }>`justify-self:${({$requester})=>$requester?'start':'end'};max-width:88%;padding:9px 11px;border-radius:${({theme})=>theme.radius.lg};background:${({theme,$requester})=>$requester?theme.color.neutral[100]:theme.color.brand};color:${({theme,$requester})=>$requester?theme.color.text:theme.color.onBrand};strong{display:block;font-size:12px}p{margin:3px 0;font-size:13.5px;line-height:1.45;white-space:pre-wrap}small{font-size:11px;opacity:.72}`;
const PublicReply = styled(ControlScope).attrs({as:'form'})`display:grid;gap:10px;button{justify-self:end}`;

const initials=(value:string)=>value.split(/[-_.@\s]+/).filter(Boolean).slice(0,2).map(part=>part[0]?.toUpperCase()).join('');
const toDraft=(details:WorkItemDetails):Draft=>({
  title:details.title,description:details.description??'',kind:details.kind,stageId:details.stageId??'',priority:details.priority,
  responsibleId:details.responsibleId??'',teamId:details.teamId??'',origin:details.origin??1,requesterId:details.requesterId??'',requesterName:details.requesterName??'',requesterEmail:details.requesterEmail??'',
  startDate:details.startDate??'',dueDate:details.dueDate??'',estimatedHours:details.estimatedHours?.toString()??'',remainingHours:details.remainingHours?.toString()??'',points:details.points?.toString()??'',acceptanceCriteria:details.acceptanceCriteria??'',
});
// A API recusa estes valores; o aviso junto do campo evita a surpresa de ver o número sumir ao salvar.
const draftErrors=(draft:Draft)=>({
  dueDate:draft.startDate&&draft.dueDate&&draft.dueDate<draft.startDate?'O prazo não pode ser antes da data de início.':undefined,
  estimatedHours:draft.estimatedHours!==''&&!(Number(draft.estimatedHours)>0)?'Informe um valor maior que zero.':undefined,
  remainingHours:draft.remainingHours!==''&&Number(draft.remainingHours)<0?'Informe zero ou mais.':undefined,
  points:draft.points!==''&&!(Number.isInteger(Number(draft.points))&&Number(draft.points)>=0)?'Use um número inteiro.':undefined,
});
// Com o campo numérico em foco, a roda do mouse mudava o valor em vez de rolar a tela.
const releaseOnWheel=(event:WheelEvent<HTMLInputElement>)=>event.currentTarget.blur();
const numberOrNull=(value:string)=>value.trim()===''?null:Number(value);
const formatBytes=(value?:number)=>!value?'0 B':value<1024?`${value} B`:value<1048576?`${(value/1024).toFixed(1)} KB`:`${(value/1048576).toFixed(1)} MB`;
const parseOptions=(value?:string)=>{try{return JSON.parse(value??'[]') as string[];}catch{return [];}};
const parseSelected=(value?:string)=>{try{return JSON.parse(value??'[]') as string[];}catch{return [];}};

interface TaskDetailDrawerProps {
  item: BacklogItem | null;
  projectKey: string;
  sprintName?: string;
  onOpenChange: (open:boolean)=>void;
  onItemUpdated?: (item:BacklogItem)=>void;
  onOpenSubtask?: (workItemId:string)=>void;
}

export function TaskDetailDrawer({item,projectKey,sprintName,onOpenChange,onItemUpdated,onOpenSubtask}:TaskDetailDrawerProps){
  const queryClient=useQueryClient();
  const realMode=Boolean(api.getToken())&&!previewMode;
  const [draft,setDraft]=useState<Draft|null>(null);
  const [saveState,setSaveState]=useState<'idle'|'saving'|'saved'|'error'>('idle');
  const [assigneeId,setAssigneeId]=useState('');
  const [transferBoardId,setTransferBoardId]=useState('');
  const [transferStageId,setTransferStageId]=useState('');
  const [assigneeOpen,setAssigneeOpen]=useState(false);
  const [assigneeSearch,setAssigneeSearch]=useState('');
  const [assigneeFeedback,setAssigneeFeedback]=useState('');
  const assigneeWrapRef=useRef<HTMLDivElement>(null);
  const [editingTitle,setEditingTitle]=useState(false);
  const titleBeforeEditRef=useRef('');
  const editingTitleRef=useRef(false);
  const [subtaskTitle,setSubtaskTitle]=useState('');
  const [subtaskResponsibleId,setSubtaskResponsibleId]=useState('');
  const [subtaskKind,setSubtaskKind]=useState<number>(WorkItemKind.Subtask);
  const [linkForm,setLinkForm]=useState({targetWorkItemId:'',type:1});
  const [customValues,setCustomValues]=useState<Record<string,string>>({});
  const [publicReply,setPublicReply]=useState('');
  const [downloadError,setDownloadError]=useState<Error|null>(null);
  const [activeTab,setActiveTab]=useState<'description'|'comments'|'subtasks'|'attachments'|'history'|'timeline'|'git'|`method:${string}`>('description');

  const fallback=useMemo<WorkItemDetails|null>(()=>item?{
    id:item.id,number:item.number??0,reference:item.number?`${projectKey}-${item.number}`:`${projectKey}-${item.id.slice(-4).toUpperCase()}`,
    boardId:item.boardId,boardName:item.boardName,projectKey,teamId:item.teamId,stageId:item.stageId,stageName:item.stageName,
    workflowStatusId:item.workflowStatusId,workflowStatusName:item.workflowStatusName,parentId:item.parentId,sprintId:item.sprintId,sprintName,
    kind:item.kind,origin:item.origin??1,title:item.title,description:item.description,priority:item.priority,responsibleId:item.responsibleId,
    participants:(item.assigneeIds??[]).map(userId=>({userId})),requesterId:item.requesterId,requesterName:item.requesterName,requesterEmail:item.requesterEmail,
    startDate:item.startDate,dueDate:item.dueDate,createdAt:item.createdAt??new Date().toISOString(),updatedAt:item.createdAt??new Date().toISOString(),completedAt:item.completedAt,
    estimatedHours:item.estimatedHours,remainingHours:item.remainingHours,realizedHours:0,points:item.points,tags:[],acceptanceCriteria:item.acceptanceCriteria,isArchived:false,
    checklist:[],subtasks:[],attachmentsCount:0,commentsCount:0,followerIds:[],isFollowing:false,links:[],customFields:[],version:item.version??'',
  }:null,[item,projectKey,sprintName]);

  const detailsQuery=useQuery<WorkItemDetails>({queryKey:['work-item',item?.id],queryFn:()=>api.getWorkItemDetails(item!.id),enabled:Boolean(item)&&realMode,retry:false});
  const details=detailsQuery.data??fallback;
  const projectAccess=useProjectAccess(realMode?details?.projectId:undefined);
  const can=realMode?projectAccess:fullProjectAccess;
  const stagesQuery=useQuery<StageOption[]>({queryKey:['stages',details?.boardId],queryFn:()=>api.getBoardStages(details!.boardId!),enabled:Boolean(details?.boardId)&&realMode});
  const transferBoards=useQuery<Array<{id:string;name:string;projectId:string}>>({queryKey:['boards'],queryFn:()=>api.getBoards(),enabled:Boolean(details)&&realMode});
  const transferStages=useQuery<StageOption[]>({queryKey:['stages',transferBoardId],queryFn:()=>api.getBoardStages(transferBoardId),enabled:Boolean(transferBoardId)&&realMode});
  const usersQuery=useQuery<AssignableUser[]>({queryKey:['assignable-users',details?.projectId],queryFn:()=>api.getAssignableUsers(details!.projectId!),enabled:Boolean(details?.projectId)&&realMode});
  // Quem cria mas não atribui recebe só a si mesmo e consegue assumir a subtarefa.
  const subtaskUsersQuery=useQuery<AssignableUser[]>({queryKey:['assignable-users',details?.projectId,'creation'],queryFn:()=>api.getAssignableUsers(details!.projectId!,true),enabled:Boolean(details?.projectId)&&realMode&&activeTab==='subtasks'});
  const projectQuery=useQuery<ProjectOption>({queryKey:['project',details?.projectId],queryFn:()=>api.getProject(details!.projectId!),enabled:Boolean(details?.projectId)&&realMode});
  const sprintsQuery=useQuery<Array<{id:string;name:string;status:number}>>({queryKey:['project-sprints',details?.projectId],queryFn:()=>api.getProjectSprints(details!.projectId!),enabled:Boolean(details?.projectId)&&realMode});
  const attachmentsQuery=useQuery<Attachment[]>({queryKey:['work-item-attachments',details?.id],queryFn:()=>api.getAttachments(details!.id),enabled:Boolean(details)&&realMode});
  // Aba Git (HU-0002): só aparece quando a tarefa é do método; 404 apenas a esconde.
  const gitQuery=useTaskGit(details?.projectId,details?.id,realMode);
  // Abas do método (HU-0008): Documento, PRD e Corpo da task; itens fora do método não ganham aba.
  const methodTabs=useMethodDocumentTabs(realMode?details?.projectId:undefined,realMode?details?.id:undefined);
  const activeMethodTab=methodTabs.find(tab=>tab.id===activeTab);

  useEffect(()=>{if(details){setDraft(toDraft(details));setCustomValues(Object.fromEntries(details.customFields.map(field=>[field.fieldId,field.value??''])));}},[details]);
  useEffect(()=>{setActiveTab('description');setSubtaskResponsibleId('');setAssigneeOpen(false);setAssigneeSearch('');setEditingTitle(false);},[item?.id]);
  // fecha o popover de responsaveis ao clicar fora dele
  useEffect(()=>{
    if(!assigneeOpen)return;
    const onPointerDown=(event:PointerEvent)=>{if(!assigneeWrapRef.current?.contains(event.target as Node))setAssigneeOpen(false);};
    document.addEventListener('pointerdown',onPointerDown);
    return()=>document.removeEventListener('pointerdown',onPointerDown);
  },[assigneeOpen]);

  const invalidate=async()=>Promise.all([
    queryClient.invalidateQueries({queryKey:['work-item',item?.id]}),
    queryClient.invalidateQueries({queryKey:['project-backlog']}),
    queryClient.invalidateQueries({queryKey:['task-timeline',item?.id]}),
  ]);
  const update=useMutation({
    mutationFn:async(next:Draft)=>{if(realMode&&details)await api.updateWorkItem(details.id,{title:next.title,description:next.description||null,kind:next.kind,stageId:next.stageId||null,priority:next.priority,responsibleId:next.responsibleId||null,teamId:next.teamId||null,origin:next.origin,requesterId:next.requesterId||null,requesterName:next.requesterName||null,requesterEmail:next.requesterEmail||null,startDate:next.startDate||null,dueDate:next.dueDate||null,estimatedHours:numberOrNull(next.estimatedHours),remainingHours:numberOrNull(next.remainingHours),points:numberOrNull(next.points),acceptanceCriteria:next.acceptanceCriteria||null});return next;},
    onMutate:async(next)=>{
      setSaveState('saving');
      if(!details)return {previous:undefined};
      const key=['work-item',details.id] as const;
      await queryClient.cancelQueries({queryKey:key});
      const previous=queryClient.getQueryData<WorkItemDetails>(key);
      const selectedStage=stagesQuery.data?.find(stage=>stage.id===next.stageId);
      queryClient.setQueryData<WorkItemDetails>(key,current=>current?{
        ...current,...next,
        stageId:next.stageId||undefined,
        stageName:selectedStage?.name,
        workflowStatusId:selectedStage?.workflowStatusId,
        workflowStatusName:selectedStage?.statusName,
        teamId:next.teamId||undefined,
        teamName:projectQuery.data?.teams.find(team=>team.id===next.teamId)?.name,
        estimatedHours:numberOrNull(next.estimatedHours)??undefined,
        remainingHours:numberOrNull(next.remainingHours)??undefined,
        points:numberOrNull(next.points)??undefined,
      }:current);
      return {previous};
    },
    onSuccess:async(next)=>{setSaveState('saved');if(item)onItemUpdated?.({...item,title:next.title,description:next.description,kind:next.kind,stageId:next.stageId||undefined,stageName:stagesQuery.data?.find(stage=>stage.id===next.stageId)?.name,priority:next.priority,responsibleId:next.responsibleId||undefined,teamId:next.teamId||undefined,origin:next.origin,requesterId:next.requesterId||undefined,requesterName:next.requesterName||undefined,requesterEmail:next.requesterEmail||undefined,startDate:next.startDate||undefined,dueDate:next.dueDate||undefined,estimatedHours:numberOrNull(next.estimatedHours)??undefined,remainingHours:numberOrNull(next.remainingHours)??undefined,points:numberOrNull(next.points)??undefined,acceptanceCriteria:next.acceptanceCriteria||undefined});if(realMode)await invalidate();},
    onError:(_error,_next,context)=>{
      if(details&&context?.previous)queryClient.setQueryData(['work-item',details.id],context.previous);
      setSaveState('error');
    },
  });
  const commit=(next:Draft)=>{setDraft(next);update.mutate(next);};
  const change=<K extends keyof Draft>(key:K,value:Draft[K],immediate=false)=>{if(!draft)return;const next={...draft,[key]:value};setDraft(next);if(immediate)commit(next);};
  const saveDescription=useCallback(async(description:string)=>{
    if(!draft)return;
    const next={...draft,description};
    setDraft(next);
    await update.mutateAsync(next);
  },[draft,update]);

  const assignees=useMutation({mutationFn:({userId,add}:{userId:string;add:boolean})=>add?api.assignUser(details!.id,userId):api.removeAssignee(details!.id,userId),onMutate:()=>setAssigneeFeedback(''),onSuccess:async(_result,variables)=>{setAssigneeId('');setAssigneeFeedback(variables.add?'Responsável adicionado.':'Responsável removido.');await invalidate();}});
  // Só os tipos que a API aceita sob este item (WorkItemHierarchyRules); vazio quando ele não aceita filhos.
  const childKinds=details?allowedChildKinds(details.kind):[];
  const childKind=childKinds.includes(subtaskKind)?subtaskKind:childKinds[0];
  const subtask=useMutation({
    mutationFn:async()=>({result:await api.createWorkItem({boardId:details!.boardId,stageId:details!.stageId,parentId:details!.id,projectId:details!.projectId,responsibleId:subtaskResponsibleId,title:subtaskTitle,kind:childKind,priority:1,position:(details!.subtasks.length+1)*100}),title:subtaskTitle}),
    onSuccess:async({result,title})=>{
      setSubtaskTitle('');await invalidate();
      const workItemId=typeof result==='string'?result:(result as {id?:string})?.id;
      if(workItemId){onOpenSubtask?.(workItemId);return;}
      if(onOpenSubtask){
        const created=(await api.getSubItems(details!.id) as Array<{id:string;title:string}>).find(child=>child.title===title);
        if(created)onOpenSubtask(created.id);
      }
    },
  });
  const sprint=useMutation({mutationFn:(sprintId:string|null)=>api.planSprint(details!.projectId!,sprintId,[details!.id]),onSuccess:invalidate});
  const link=useMutation({mutationFn:()=>api.addWorkItemLink(details!.id,linkForm.targetWorkItemId,linkForm.type),onSuccess:async()=>{setLinkForm({targetWorkItemId:'',type:1});await invalidate();}});
  const removeLink=useMutation({mutationFn:(linkId:string)=>api.removeWorkItemLink(details!.id,linkId),onSuccess:invalidate});
  const following=useMutation({mutationFn:(follow:boolean)=>api.setWorkItemFollowing(details!.id,follow),onMutate:follow=>{queryClient.setQueryData<WorkItemDetails>(['work-item',details!.id],current=>current?{...current,isFollowing:follow}:current);},onSuccess:invalidate,onError:(_error,follow)=>{queryClient.setQueryData<WorkItemDetails>(['work-item',details!.id],current=>current?{...current,isFollowing:!follow}:current);}});
  const customFields=useMutation({mutationFn:()=>api.setWorkItemCustomFields(details!.id,customValues),onMutate:()=>setSaveState('saving'),onSuccess:async()=>{setSaveState('saved');await invalidate();},onError:()=>setSaveState('error')});
  const publicResponse=useMutation({mutationFn:()=>api.replyToExternalRequest(details!.externalCommunication!.protocol,publicReply.trim()),onSuccess:async()=>{setPublicReply('');await queryClient.invalidateQueries({queryKey:['work-item',details!.id]});}});
  const upload=useMutation({mutationFn:(file:File)=>api.uploadAttachment(details!.id,file),onSuccess:()=>queryClient.invalidateQueries({queryKey:['work-item-attachments',details?.id]})});
  const removeAttachment=useMutation({
    mutationFn:(attachmentId:string)=>api.deleteAttachment(details!.id,attachmentId),
    onSuccess:()=>{
      queryClient.invalidateQueries({queryKey:['work-item-attachments',details?.id]});
      queryClient.invalidateQueries({queryKey:['work-item',details?.id]});
    },
  });
  const archive=useMutation({mutationFn:()=>details!.isArchived?api.reactivateWorkItem(details!.id):api.archiveWorkItem(details!.id),onSuccess:async()=>{await invalidate();onOpenChange(false);}});
  const transfer=useMutation({mutationFn:()=>api.transferWorkItem(details!.id,transferBoardId,transferStageId),onSuccess:async()=>{setTransferBoardId('');setTransferStageId('');await invalidate();},onError:()=>setSaveState('error')});
  const duplicate=useMutation({mutationFn:()=>api.duplicateWorkItem(details!.id),onSuccess:async()=>{setSaveState('saved');await invalidate();}});

  const onUpload=(event:ChangeEvent<HTMLInputElement>)=>{const file=event.target.files?.[0];if(file)upload.mutate(file);event.target.value='';};
  const uploadDescriptionImage=useCallback(async(file:File)=>{
    if(!details)throw new Error('Tarefa indisponível.');
    const extension=file.type.split('/')[1]?.replace('jpeg','jpg')||'png';
    const normalized=file.name&&file.name.includes('.')
      ? file
      : new File([file],`imagem-colada-${Date.now()}.${extension}`,{type:file.type||'image/png'});
    const attachment=await upload.mutateAsync(normalized) as Attachment;
    await queryClient.invalidateQueries({queryKey:['work-item',details.id]});
    return {attachmentId:attachment.id,alt:attachment.fileName||normalized.name};
  },[details,queryClient,upload]);
  const downloadAttachment=async(attachment:Attachment)=>{setDownloadError(null);try{const blob=await api.downloadAttachment(details!.id,attachment.id);const url=URL.createObjectURL(blob);const anchor=document.createElement('a');anchor.href=url;anchor.download=attachment.fileName;anchor.click();URL.revokeObjectURL(url);}catch(error){setDownloadError(error as Error);}};
  // Toda ação da gaveta que falha avisa no topo; vale a falha mais recente. Transferência e resposta pública avisam no próprio painel.
  const actions=[update,assignees,subtask,sprint,link,removeLink,following,customFields,upload,removeAttachment,archive,duplicate];
  const failed=actions.filter(action=>action.error).sort((a,b)=>b.submittedAt-a.submittedAt)[0];
  const actionError=(failed?.error as Error|undefined)??downloadError;
  // Ao abrir outra tarefa, a falha da anterior não aparece nela.
  useEffect(()=>{actions.filter(action=>action.isError).forEach(action=>action.reset());setDownloadError(null);setSaveState(current=>current==='error'?'idle':current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[item?.id]);
  const submitSubtask=(event:FormEvent)=>{event.preventDefault();if(subtaskTitle.trim()&&subtaskResponsibleId&&realMode)subtask.mutate();};
  const submitLink=(event:FormEvent)=>{event.preventDefault();if(linkForm.targetWorkItemId&&realMode)link.mutate();};
  const availableUsers=usersQuery.data?.filter(user=>!details?.participants.some(person=>person.userId===user.id))??[];
  const currentResponsibleIsEligible=Boolean(draft?.responsibleId&&usersQuery.data?.some(user=>user.id===draft.responsibleId));
  const currentResponsibleLabel=details?.responsibleName
    || details?.participants.find(person=>person.userId===draft?.responsibleId)?.displayName
    || (draft?.responsibleId ? `Usuário ${draft.responsibleId.slice(0,8)}` : '');
  const userLabel=(id:string)=>{const user=usersQuery.data?.find(current=>current.id===id);return user?userDisplayLabel(user):`Usuário ${id.slice(0,8)}`;};
  const participantLabel=(person:{userId:string;displayName?:string})=>person.displayName||userLabel(person.userId);
  const searchTerm=assigneeSearch.trim().toLocaleLowerCase('pt-BR');
  const searchableUsers=searchTerm?availableUsers.filter(user=>userDisplayLabel(user).toLocaleLowerCase('pt-BR').includes(searchTerm)):availableUsers;
  // responsavel principal primeiro na pilha de avatares do header
  const stackedAssignees=details?[...details.participants].sort((a,b)=>Number(b.userId===draft?.responsibleId)-Number(a.userId===draft?.responsibleId)).slice(0,3):[];

  // ref espelha o estado para blur/Escape nao dispararem duas vezes no mesmo ciclo
  const startTitleEdit=()=>{if(!draft||!can.canEditTasks)return;titleBeforeEditRef.current=draft.title;editingTitleRef.current=true;setEditingTitle(true);};
  const finishTitleEdit=()=>{
    if(!editingTitleRef.current||!draft)return;
    editingTitleRef.current=false;setEditingTitle(false);
    const trimmed=draft.title.trim();
    if(!trimmed){change('title',titleBeforeEditRef.current);return;}
    if(trimmed!==titleBeforeEditRef.current)commit({...draft,title:trimmed});else if(trimmed!==draft.title)change('title',trimmed);
  };
  const cancelTitleEdit=()=>{if(!editingTitleRef.current)return;editingTitleRef.current=false;setEditingTitle(false);change('title',titleBeforeEditRef.current);};
  const errors=draft?draftErrors(draft):undefined;
  const invalid=(key:keyof ReturnType<typeof draftErrors>)=>errors?.[key]?{'aria-invalid':true,'aria-describedby':`task-${key}-error`}:{};
  const onTitleKeyDown=(event:KeyboardEvent<HTMLInputElement>)=>{if(event.key==='Enter'){event.preventDefault();finishTitleEdit();}};

  // Escape fecha primeiro o popover / a edicao do titulo; so depois o modal
  const onEscapeKeyDown=(event:globalThis.KeyboardEvent)=>{
    if(assigneeOpen){event.preventDefault();setAssigneeOpen(false);return;}
    if(editingTitleRef.current){event.preventDefault();cancelTitleEdit();}
  };

  return <Dialog.Root open={Boolean(item)} onOpenChange={onOpenChange}><Dialog.Portal><Overlay/>{item&&<Sheet aria-describedby={`task-description-${item.id}`} onEscapeKeyDown={onEscapeKeyDown}>
    <Header>
      <HeaderGroup>
        <span className="kind"><GitBranch size={13}/>Item de trabalho</span>
        {saveState==='saving'&&<SaveState><LoaderCircle size={11}/>Salvando...</SaveState>}
        {saveState==='saved'&&<SaveState><Check size={11}/>Salvo</SaveState>}
        {saveState==='error'&&<SaveState $error>Falha ao salvar</SaveState>}
      </HeaderGroup>
      <div style={{display:'flex',gap:4,alignItems:'center'}}>
        {details&&draft&&(
          <AssigneeWrap ref={assigneeWrapRef}>
            <HeaderAssignee type="button" aria-haspopup="dialog" aria-expanded={assigneeOpen} aria-controls={`task-assignees-${item.id}`} title="Clique para adicionar ou remover responsáveis" onClick={()=>setAssigneeOpen(open=>!open)}>
              <AvatarStack aria-hidden>{stackedAssignees.length===0?<Avatar>—</Avatar>:stackedAssignees.map(person=><Avatar key={person.userId}>{initials(participantLabel(person))||'—'}</Avatar>)}</AvatarStack>
              <span className="count">{details.participants.length} {details.participants.length===1?'responsável':'responsáveis'}</span>
              <UserPlus size={14}/>
            </HeaderAssignee>
            {assigneeOpen&&<AssigneePopover id={`task-assignees-${item.id}`} role="dialog" aria-label="Gerenciar responsáveis">
              <PopoverTitle>Responsáveis<small>{details.participants.length} alocado(s)</small></PopoverTitle>
              <PopoverList>
                {details.participants.map(person=>{const label=participantLabel(person);const primary=person.userId===draft.responsibleId;return <PopoverRow key={person.userId} data-user-id={person.userId}><Avatar>{initials(label)||'—'}</Avatar><span className="name">{label}</span>{primary?<PrimaryLabel>Principal</PrimaryLabel>:realMode&&can.canAssign&&<IconButton as={ActionButton} $danger aria-label={`Remover ${label} dos responsáveis`} disabled={assignees.isPending&&!(assignees.variables?.userId===person.userId&&!assignees.variables.add)} loading={assignees.isPending&&assignees.variables?.userId===person.userId&&!assignees.variables.add} loadingLabel={`Removendo ${label} dos responsáveis`} onClick={()=>assignees.mutate({userId:person.userId,add:false})}><X size={13}/></IconButton>}</PopoverRow>;})}
                {details.participants.length===0&&<Empty>Nenhum responsável alocado.</Empty>}
              </PopoverList>
              {realMode&&can.canAssign&&<>
                <PopoverSearch><Search size={13}/><input autoFocus aria-label="Buscar pessoa para adicionar" placeholder="Buscar pessoa para adicionar..." value={assigneeSearch} onChange={e=>setAssigneeSearch(e.target.value)}/></PopoverSearch>
                <PopoverList $scroll aria-label="Pessoas disponíveis">
                  {searchableUsers.map(user=>{const label=userDisplayLabel(user);return <PopoverOption as={ActionButton} key={user.id} data-user-id={user.id} type="button" disabled={assignees.isPending&&!(assignees.variables?.userId===user.id&&assignees.variables.add)} loading={assignees.isPending&&assignees.variables?.userId===user.id&&assignees.variables.add} loadingLabel={`Adicionando ${label} como responsável`} aria-label={`Adicionar ${label} como responsável`} onClick={()=>assignees.mutate({userId:user.id,add:true})}><Avatar>{initials(label)||'—'}</Avatar><span className="name">{label}</span><Plus size={13}/></PopoverOption>;})}
                  {searchableUsers.length===0&&<Empty>{availableUsers.length===0?'Todas as pessoas já estão alocadas.':'Nenhuma pessoa encontrada.'}</Empty>}
                </PopoverList>
              </>}
            </AssigneePopover>}
          </AssigneeWrap>
        )}
        {details&&<IconButton as={ActionButton} title={details.isFollowing?'Deixar de seguir':'Seguir tarefa'} loading={following.isPending} loadingLabel="Atualizando acompanhamento" onClick={()=>realMode&&following.mutate(!details.isFollowing)}>{details.isFollowing?<EyeOff size={16}/>:<Eye size={16}/>}</IconButton>}
        <Close aria-label="Fechar modal"><X size={18}/></Close>
      </div>
    </Header>
    {actionError&&<TaskError>{actionError.message}</TaskError>}
    {!details||!draft?<Progress>{detailsQuery.isLoading?'Carregando detalhes...':'Preparando tarefa...'}</Progress>:<Body>
      <TypeLine><TypeBadge $kind={draft.kind} title={kindMeta(draft.kind).description}>{kindMeta(draft.kind).label}</TypeBadge><ItemCode>{details.number ? `#${details.number}` : 'Item'}</ItemCode><ItemFact>{details.boardName}</ItemFact><ItemFact aria-hidden="true">·</ItemFact><ItemFact aria-label="Coluna atual">{stagesQuery.data?.find(stage=>stage.id===draft.stageId)?.name||details.stageName||'Sem coluna'}</ItemFact>{draft.origin!==1&&<OriginBadge $external={draft.origin===2}>{originNames[draft.origin]??'Origem não informada'}</OriginBadge>}{details.isArchived&&<OriginBadge>Arquivada</OriginBadge>}</TypeLine>
      {editingTitle
        ?<><Dialog.Title style={{position:'absolute',width:1,height:1,overflow:'hidden'}}>{draft.title}</Dialog.Title><TitleInput autoFocus aria-label="Editar título" maxLength={500} value={draft.title} onChange={e=>change('title',e.target.value)} onBlur={finishTitleEdit} onKeyDown={onTitleKeyDown} onFocus={e=>e.currentTarget.select()}/></>
        :<TitleRow><Title title="Clique duas vezes para editar o título" onDoubleClick={startTitleEdit}>{draft.title}</Title>{can.canEditTasks&&<EditTitle type="button" aria-label="Editar título" title="Editar título" onClick={startTitleEdit}><Pencil size={16}/></EditTitle>}</TitleRow>}
      <span id={`task-description-${item.id}`} style={{position:'absolute',width:1,height:1,overflow:'hidden'}}>Detalhes editáveis da tarefa {draft.title}.</span>
      {detailsQuery.error&&<ErrorBox>{(detailsQuery.error as Error).message}. Exibindo os dados disponíveis na tela atual.</ErrorBox>}

      <Tabs aria-label="Seções da tarefa">
        <Tab $active={activeTab==='description'} onClick={()=>setActiveTab('description')}>Descrição</Tab>
        {methodTabs.map(tab=><Tab key={tab.id} type="button" $active={activeTab===tab.id} aria-current={activeTab===tab.id?'true':undefined} onClick={()=>setActiveTab(tab.id)}>{tab.label}</Tab>)}
        <Tab $active={activeTab==='comments'} onClick={()=>setActiveTab('comments')}>Comentários</Tab>
        <Tab $active={activeTab==='subtasks'} onClick={()=>setActiveTab('subtasks')}>Subtarefas</Tab>
        <Tab $active={activeTab==='attachments'} onClick={()=>setActiveTab('attachments')}>Anexos</Tab>
        <Tab $active={activeTab==='history'} onClick={()=>setActiveTab('history')}>Histórico</Tab>
        <Tab $active={activeTab==='timeline'} onClick={()=>setActiveTab('timeline')}>Linha do tempo</Tab>
        {gitQuery.data&&<Tab $active={activeTab==='git'} onClick={()=>setActiveTab('git')}><GitBranch size={13} aria-hidden="true" style={{verticalAlign:'-2px',marginRight:4}}/>Git</Tab>}
      </Tabs>

      {activeTab==='description'&&<TabPanel>
      <EditGate allowed={can.canEditTasks}>
      <DetailBlock $tone="content" $flush><h2><FileText/>Descrição</h2><RichTaskDescriptionEditor readOnly={!can.canEditTasks} value={draft.description} workItemId={details.id} onSave={saveDescription} onOpenAttachments={()=>setActiveTab('attachments')} onUploadImage={realMode?uploadDescriptionImage:undefined}/></DetailBlock>
      <DetailBlock $tone="content"><h2><ListChecks/>Critérios de aceite</h2><Field as="div"><textarea aria-label="Critérios de aceite" value={draft.acceptanceCriteria} onChange={e=>change('acceptanceCriteria',e.target.value)} onBlur={()=>commit(draft)} placeholder="Condições objetivas para concluir esta tarefa"/></Field></DetailBlock>
      <DetailBlock $tone="management"><h2><ClipboardList/>Dados principais</h2><FormGrid $columns={4}>
        <Field>Status<select disabled={!can.canMoveTasks} value={draft.stageId} onChange={e=>change('stageId',e.target.value,true)}><option value="" disabled>Escolha uma coluna</option>{stagesQuery.data?.map(stage=><option key={stage.id} value={stage.id}>{stage.name}</option>)}</select></Field>
        <Field>Responsável principal<select aria-label="Responsável principal" disabled={!can.canAssign} value={draft.responsibleId} onChange={e=>change('responsibleId',e.target.value,true)}><option value="">Não atribuído</option>{draft.responsibleId&&!currentResponsibleIsEligible&&<option value={draft.responsibleId} disabled>{currentResponsibleLabel} (sem acesso atual)</option>}{usersQuery.data?.map(user=><option key={user.id} value={user.id}>{userDisplayLabel(user)}</option>)}</select></Field>
        <Field>Prioridade<select value={draft.priority} onChange={e=>change('priority',Number(e.target.value),true)}><option value={0}>Baixa</option><option value={1}>Média</option><option value={2}>Alta</option><option value={3}>Crítica</option></select></Field>
        <Field>Tipo<select value={draft.kind} onChange={e=>change('kind',Number(e.target.value),true)} title={kindMeta(draft.kind).description}>{kindDisplayOrder.map(id=><option key={id} value={id} label={workItemKinds[id].label} title={workItemKinds[id].description}>{workItemKinds[id].label} — {workItemKinds[id].description}</option>)}</select></Field>
      </FormGrid><MoreFields storageKey="prisma-task-more-main" summary="equipe e origem" itemId={details.id} hasValue={Boolean(draft.teamId)||draft.origin!==1}><FormGrid $columns={4}>
        <Field>Equipe<select value={draft.teamId} onChange={e=>change('teamId',e.target.value,true)}><option value="">Herdar do quadro</option>{projectQuery.data?.teams.map(team=><option key={team.id} value={team.id}>{team.name}</option>)}</select></Field>
        <Field>Origem<select value={draft.origin} onChange={e=>change('origin',Number(e.target.value),true)}>{Object.entries(originNames).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></Field>
      </FormGrid></MoreFields></DetailBlock>

      <DetailPair>
      <DetailBlock $tone="management"><h2><CalendarDays/>Planejamento</h2><FormGrid>
        <Field>Data de início<input type="date" value={draft.startDate} onChange={e=>change('startDate',e.target.value)} onBlur={()=>commit(draft)}/></Field>
        <FieldWithError error={errors?.dueDate} errorId="task-dueDate-error"><Field>Prazo<input type="date" min={draft.startDate||undefined} value={draft.dueDate} {...invalid('dueDate')} onChange={e=>change('dueDate',e.target.value)} onBlur={()=>commit(draft)}/></Field></FieldWithError>
        {details.projectId&&<Field $wide>Sprint<select aria-label='Sprint da tarefa' value={details.sprintId??''} disabled={sprint.isPending||!can.canScheduleSprint} onChange={event=>sprint.mutate(event.target.value||null)}><option value=''>Product Backlog</option>{sprintsQuery.data?.filter(current=>current.status===1||current.status===2||current.id===details.sprintId).map(current=><option key={current.id} value={current.id}>{current.name}</option>)}</select></Field>}
      </FormGrid></DetailBlock>
      <DetailBlock $tone="management"><h2><Timer/>Esforço</h2><FormGrid>
        <FieldWithError error={errors?.estimatedHours} errorId="task-estimatedHours-error"><Field>Horas previstas<input type="number" inputMode="decimal" min="0.25" step="0.25" value={draft.estimatedHours} {...invalid('estimatedHours')} onWheel={releaseOnWheel} onChange={e=>change('estimatedHours',e.target.value)} onBlur={()=>commit(draft)}/></Field></FieldWithError>
        <Field>Horas realizadas<input value={formatHours(details.realizedHours)} title="Soma dos apontamentos de horas" readOnly/></Field>
      </FormGrid><MoreFields storageKey="prisma-task-more-effort" summary="horas restantes e story points" itemId={details.id} hasValue={draft.points!==''||(draft.remainingHours!==''&&draft.remainingHours!==draft.estimatedHours)}><FormGrid>
        <FieldWithError error={errors?.remainingHours} errorId="task-remainingHours-error"><Field>Horas restantes<input type="number" inputMode="decimal" min="0" step="0.25" value={draft.remainingHours} {...invalid('remainingHours')} onWheel={releaseOnWheel} onChange={e=>change('remainingHours',e.target.value)} onBlur={()=>commit(draft)}/></Field></FieldWithError>
        <FieldWithError error={errors?.points} errorId="task-points-error"><Field>Story points<input type="number" inputMode="numeric" min="0" value={draft.points} {...invalid('points')} onWheel={releaseOnWheel} onChange={e=>change('points',e.target.value)} onBlur={()=>commit(draft)}/></Field></FieldWithError>
      </FormGrid></MoreFields></DetailBlock>
      </DetailPair>

      {(draft.origin!==1||details.requesterName||details.requesterEmail)&&<DetailBlock $tone="support"><h2><UserRound size={14}/>Solicitante e origem</h2><FormGrid>
        <Field>Nome do solicitante<input value={draft.requesterName} onChange={e=>change('requesterName',e.target.value)} onBlur={()=>commit(draft)}/></Field>
        <Field>E-mail<input type="email" value={draft.requesterEmail} onChange={e=>change('requesterEmail',e.target.value)} onBlur={()=>commit(draft)}/></Field>
        <Field $wide>ID interno do solicitante<input value={draft.requesterId} onChange={e=>change('requesterId',e.target.value)} onBlur={()=>commit(draft)} placeholder="Opcional para usuários internos"/></Field>
      </FormGrid></DetailBlock>}

      <DetailBlock $tone="support"><h2><UsersRound/>Responsáveis da tarefa</h2><SectionHelp>Adicione quantas pessoas forem necessárias. O responsável principal responde pela entrega.</SectionHelp><AvatarRow>{details.participants.map(person=>{const label=person.displayName||userLabel(person.userId);const primary=person.userId===draft.responsibleId;return <Person key={person.userId}><Avatar>{initials(label)}</Avatar>{label}{primary&&<PrimaryLabel>Principal</PrimaryLabel>}{!primary&&realMode&&can.canAssign&&<ActionButton aria-label={`Remover responsável ${label}`} loading={assignees.isPending&&assignees.variables?.userId===person.userId&&!assignees.variables.add} loadingLabel={`Removendo responsável ${label}`} onClick={()=>assignees.mutate({userId:person.userId,add:false})}><X size={11}/></ActionButton>}</Person>;})}{details.participants.length===0&&<Empty>Nenhum responsável alocado.</Empty>}</AvatarRow>{realMode&&can.canAssign&&<InlineForm aria-label="Adicionar responsável" onSubmit={event=>{event.preventDefault();if(assigneeId)assignees.mutate({userId:assigneeId,add:true});}}><select aria-label="Novo responsável" value={assigneeId} onChange={e=>setAssigneeId(e.target.value)}><option value="">Selecionar pessoa...</option>{availableUsers.map(user=><option key={user.id} value={user.id}>{userDisplayLabel(user)}</option>)}</select><Button as={ActionButton} type="submit" disabled={!assigneeId} loading={assignees.isPending&&assignees.variables?.add===true} loadingLabel="Adicionando responsável"><UserPlus size={12}/>Adicionar responsável</Button></InlineForm>}{assigneeFeedback&&<ActionFeedback role="status">{assigneeFeedback}</ActionFeedback>}</DetailBlock>

      {realMode&&<DetailBlock $tone="support"><h2><TagsIcon/>Classificação</h2><TaskTaxonomyPanel workItemId={details.id} taskTypeId={details.taskTypeId} points={details.points} tagIds={details.tags.map(tag=>tag.id)} showPoints={false} onChanged={invalidate}/></DetailBlock>}

      </EditGate>
      <DetailBlock $tone="support"><h2><Link2/>Dependências e bloqueios</h2>{details.links.length>0?<List>{details.links.map(current=><Row key={current.id}><div><strong>{current.isIncoming?'Recebido: ':''}{linkTypeNames[current.type]??'Relacionado'} · {current.relatedNumber?`#${current.relatedNumber} · `:''}{current.relatedTitle}</strong><small>{current.relatedWorkItemId}</small></div>{realMode&&can.canEditTasks&&<IconButton as={ActionButton} $danger aria-label="Remover relacionamento" loading={removeLink.isPending&&removeLink.variables===current.id} loadingLabel="Removendo relacionamento" onClick={()=>removeLink.mutate(current.id)}><Trash2 size={13}/></IconButton>}</Row>)}</List>:<SectionHelp>Nenhuma dependência ou bloqueio.</SectionHelp>}{realMode&&can.canEditTasks&&details.projectId&&<InlineForm onSubmit={submitLink}><DependencyAutocomplete projectId={details.projectId} excludeWorkItemId={details.id} disabled={link.isPending} onSelect={selected=>setLinkForm({...linkForm,targetWorkItemId:selected?.id??''})}/><select value={linkForm.type} onChange={e=>setLinkForm({...linkForm,type:Number(e.target.value)})}>{Object.entries(linkTypeNames).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select><Button as={ActionButton} type="submit" disabled={!linkForm.targetWorkItemId} loading={link.isPending} loadingLabel="Vinculando"><Link2 size={12}/>Vincular</Button></InlineForm>}</DetailBlock>

      {details.customFields.length>0&&<DetailBlock $tone="support"><h2><SlidersHorizontal/>Campos personalizados</h2><EditGate allowed={can.canEditTasks}><FormGrid>{details.customFields.map(field=><CustomFieldInput key={field.fieldId} field={field} value={customValues[field.fieldId]??''} users={usersQuery.data??[]} teams={projectQuery.data?.teams??[]} onChange={value=>setCustomValues(current=>({...current,[field.fieldId]:value}))}/>)}</FormGrid><BlockFooter><Button as={ActionButton} onClick={()=>customFields.mutate()} disabled={!realMode} loading={customFields.isPending} loadingLabel="Salvando campos"><Save size={12}/>Salvar campos</Button></BlockFooter></EditGate></DetailBlock>}

      {realMode&&<DetailBlock $tone="support" $flush><h2><Clock3/>Apontamento de horas</h2><TaskTimePanel workItemId={details.id} realizedHours={details.realizedHours} canLogTime={can.canLogTime}/></DetailBlock>}

      {details.externalCommunication&&<DetailBlock $tone="support"><h2><MessageSquareText/>Resposta pública ao solicitante</h2><VisibilityNote>Esta conversa é visível no acompanhamento do protocolo {details.externalCommunication.protocol}. Comentários internos e apontamentos de horas nunca aparecem aqui.</VisibilityNote><PublicConversation>{details.externalCommunication.messages.map(message=><PublicMessage key={message.id} $requester={message.authorType===1}><strong>{message.authorName}</strong><p>{message.content}</p><small>{new Date(message.createdAt).toLocaleString('pt-BR')}</small></PublicMessage>)}{details.externalCommunication.messages.length===0&&<Empty>Nenhuma mensagem pública.</Empty>}</PublicConversation>{realMode&&can.canAnswerRequests&&<PublicReply onSubmit={event=>{event.preventDefault();if(publicReply.trim())publicResponse.mutate();}}><textarea maxLength={4000} required value={publicReply} onChange={event=>setPublicReply(event.target.value)} placeholder="Escreva uma resposta que ficará visível ao solicitante."/><Button as={ActionButton} type="submit" disabled={!publicReply.trim()} loading={publicResponse.isPending} loadingLabel="Enviando resposta pública"><Send size={12}/>Enviar resposta pública</Button></PublicReply>}{publicResponse.error&&<ErrorBox>{(publicResponse.error as Error).message}</ErrorBox>}</DetailBlock>}

      {realMode&&details.projectId&&<TaskWikiPages projectId={details.projectId} workItemId={details.id} onNavigate={()=>onOpenChange(false)}/>}
      {realMode && can.canMoveTasks && <TransferPanel>
        <TransferSummary><span><span className="transfer-icon"><FolderKanban size={16}/></span><span><strong>Transferir tarefa</strong><small>Mover para outro quadro deste projeto</small></span></span><ChevronDown className="transfer-chevron" size={17}/></TransferSummary>
        <TransferContent>
          <TransferRoute aria-label="Rota da transferência"><div><small>Origem</small><strong>{details.boardName}</strong></div><ArrowRight size={16}/><div><small>Destino</small><strong>{transferBoards.data?.find(board=>board.id===transferBoardId)?.name||'Selecione um quadro'}</strong></div></TransferRoute>
          <FormGrid>
            <Field>Quadro de destino<select aria-label="Quadro de destino" value={transferBoardId} onChange={e=>{setTransferBoardId(e.target.value);setTransferStageId('');}}>
              <option value="">{transferBoards.isLoading?'Carregando quadros...':'Escolha o quadro de destino'}</option>
              {(transferBoards.data??[]).filter(board=>board.projectId===details.projectId&&board.id!==details.boardId).map(board=><option key={board.id} value={board.id}>{board.name}</option>)}
            </select></Field>
            <Field>Coluna de destino<select aria-label="Coluna de destino" disabled={!transferBoardId||transferStages.isLoading} value={transferStageId} onChange={e=>setTransferStageId(e.target.value)}>
              <option value="">{!transferBoardId?'Escolha primeiro o quadro':transferStages.isLoading?'Carregando colunas...':'Escolha a coluna de destino'}</option>
              {(transferStages.data??[]).map(stage=><option key={stage.id} value={stage.id}>{stage.name}</option>)}
            </select></Field>
          </FormGrid>
          <TransferFooter><small>A tarefa, suas subtarefas e seu histórico serão preservados. Confira o destino antes de continuar.</small><Button as={ActionButton} type="button" disabled={!transferBoardId||!transferStageId} loading={transfer.isPending} loadingLabel="Transferindo tarefa" onClick={()=>transfer.mutate()}><ArrowRight size={13}/> Transferir tarefa</Button></TransferFooter>
          {transfer.isSuccess&&<TransferNotice role="status">Transferência concluída.</TransferNotice>}
          {transfer.isError&&<ErrorBox>{(transfer.error as Error).message}</ErrorBox>}
        </TransferContent>
      </TransferPanel>}
      <ActionBar>{can.canCreateTasks&&<Button as={ActionButton} $secondary loading={duplicate.isPending} loadingLabel="Duplicando tarefa" onClick={()=>realMode&&duplicate.mutate()}><Copy size={13}/>Duplicar</Button>}{can.canDeleteTasks&&<Button as={ActionButton} $danger loading={archive.isPending} loadingLabel={details.isArchived?'Reativando tarefa':'Arquivando tarefa'} onClick={()=>realMode&&archive.mutate()}>{details.isArchived?<RotateCcw size={13}/>:<Archive size={13}/>} {details.isArchived?'Reativar':'Arquivar'}</Button>}</ActionBar>
      <AuditLine><h2>Auditoria</h2><span>Criada em {new Date(details.createdAt).toLocaleString('pt-BR')}</span><span>Atualizada em {new Date(details.updatedAt).toLocaleString('pt-BR')}</span><span>{details.commentsCount} comentário(s)</span><span>{details.attachmentsCount} anexo(s)</span></AuditLine>
      </TabPanel>}
      {activeTab==='subtasks'&&<TabPanel><DetailBlock $tone="content"><h2><CheckCircle2/>Checklist e subtarefas</h2><SectionHelp>Use o checklist para passos simples e o seletor abaixo para criar uma subtarefa ligada a esta tarefa. Selecione uma subtarefa para abrir todos os detalhes.</SectionHelp>{realMode?<EditGate allowed={can.canEditTasks}><TaskChecklistPanel workItemId={details.id} onChanged={invalidate}/></EditGate>:<Empty>Checklist disponível com dados reais.</Empty>}<List>{details.subtasks.map(child=><Row key={child.id} role='button' tabIndex={0} aria-label={'Abrir detalhes da subtarefa ' + child.title} onClick={()=>onOpenSubtask?.(child.id)} onKeyDown={event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();onOpenSubtask?.(child.id);}}} style={{cursor:onOpenSubtask?'pointer':'default'}}><div><strong>{child.number?`#${child.number} · `:''}{child.title}</strong><small>{child.completedAt?'Concluída':'Em andamento'}</small></div></Row>)}{details.subtasks.length===0&&<Empty>Nenhuma subtarefa.</Empty>}</List>{realMode&&can.canCreateTasks&&childKinds.length===0&&<SectionHelp style={{margin:'14px 0 0'}}>{kindMeta(details.kind).label} não aceita subtarefas. Use o checklist para os passos.</SectionHelp>}{realMode&&can.canCreateTasks&&childKinds.length>0&&<InlineForm onSubmit={submitSubtask}><WorkItemKindSelector className="kind-selector" ariaLabel="Tipo da subtarefa" value={childKind} onChange={setSubtaskKind} allowedKinds={childKinds}/><input value={subtaskTitle} onChange={e=>setSubtaskTitle(e.target.value)} placeholder="Nova subtarefa (somente título)"/><Field>Responsável da subtarefa<select aria-label="Responsável da subtarefa" required value={subtaskResponsibleId} onChange={event=>setSubtaskResponsibleId(event.target.value)}><option value="">Selecionar pessoa...</option>{subtaskUsersQuery.data?.map(user=><option key={user.id} value={user.id}>{userDisplayLabel(user)}</option>)}</select></Field><Button as={ActionButton} type="submit" disabled={!subtaskTitle.trim()||!subtaskResponsibleId} loading={subtask.isPending} loadingLabel="Adicionando subtarefa"><Plus size={12}/>Adicionar</Button></InlineForm>}</DetailBlock></TabPanel>}

      {activeTab==='attachments'&&<TabPanel><DetailBlock $tone="content"><h2><Paperclip/>Anexos</h2><List>{attachmentsQuery.data?.map(attachment=><Row key={attachment.id}><div><strong>{attachment.fileName}</strong><small>{formatBytes(attachment.fileSize)} · {attachment.mimeType||'arquivo'}</small></div><div style={{display:'flex',gap:4}}><IconButton as={ActionButton} aria-label={`Baixar ${attachment.fileName}`} loadingLabel={`Baixando ${attachment.fileName}`} onClick={()=>downloadAttachment(attachment)}><Download size={14}/></IconButton>{realMode&&can.canEditTasks&&<IconButton as={ActionButton} $danger aria-label={`Remover ${attachment.fileName}`} disabled={removeAttachment.isPending&&removeAttachment.variables!==attachment.id} loading={removeAttachment.isPending&&removeAttachment.variables===attachment.id} loadingLabel={`Removendo ${attachment.fileName}`} onClick={()=>{if(window.confirm(`Remover o anexo "${attachment.fileName}"?`))removeAttachment.mutate(attachment.id);}}><Trash2 size={14}/></IconButton>}</div></Row>)}{!attachmentsQuery.data?.length&&<Empty>Nenhum anexo.</Empty>}</List>{realMode&&can.canEditTasks&&<label style={{display:'inline-flex',marginTop:9}}><input type="file" hidden onChange={onUpload}/><Button as="span"><FileUp size={12}/>{upload.isPending?'Enviando...':'Adicionar anexo'}</Button></label>}</DetailBlock></TabPanel>}

      {activeTab==='comments'&&<TabPanel><DetailBlock $tone="content"><h2><MessageSquareText/>Comentários internos</h2><VisibilityNote>Visível somente para a equipe interna. Este conteúdo não é enviado nem exibido ao solicitante.</VisibilityNote>{realMode?<TaskFeed workItemId={details.id} mode="comments" canComment={can.canComment}/>:<Empty>Entre com dados reais para comentar.</Empty>}</DetailBlock></TabPanel>}
      {activeTab==='history'&&<TabPanel><DetailBlock $tone="content"><h2><Clock3/>Histórico imutável</h2><VisibilityNote>Registro cronológico das alterações desta tarefa. As movimentações ficam na Linha do Tempo.</VisibilityNote>{realMode?<TaskFeed workItemId={details.id} mode="history"/>:<Empty>Histórico disponível com dados reais.</Empty>}</DetailBlock></TabPanel>}
      {activeTab==='git'&&gitQuery.data&&details?.projectId&&<TabPanel><DetailBlock $tone="content"><h2><GitBranch/>Git</h2><TaskGitTab projectId={details.projectId} workItemId={details.id} taskTitle={details.title} onLinked={()=>{void invalidate();if(item)onItemUpdated?.(item);}}/></DetailBlock></TabPanel>}
      {activeMethodTab&&details.projectId&&<TabPanel><Suspense fallback={<Progress>Carregando documento...</Progress>}><MethodDocumentTab key={activeMethodTab.key} projectId={details.projectId} workItemId={details.id} documentKey={activeMethodTab.key} kind={activeMethodTab.kind}/></Suspense></TabPanel>}
      {activeTab==='timeline'&&<TabPanel><DetailBlock $tone="content"><h2>Linha do tempo</h2><VisibilityNote>Criação e movimentações entre colunas, da mais recente para a mais antiga.</VisibilityNote>{realMode?<TaskTimeline key={details.id} workItemId={details.id} createdAt={details.createdAt}/>:<Empty>Linha do tempo disponível com dados reais.</Empty>}</DetailBlock></TabPanel>}
    </Body>}
  </Sheet>}</Dialog.Portal></Dialog.Root>;
}

function CustomFieldInput({field,value,users,teams,onChange}:{field:WorkItemCustomField;value:string;users:AssignableUser[];teams:Array<{id:string;name:string}>;onChange:(value:string)=>void}){
  const options=parseOptions(field.optionsJson);
  if(field.type===4)return <Field>{field.name}{field.isRequired?' *':''}<select value={value} onChange={event=>onChange(event.target.value)}><option value="">Selecione...</option><option value="true">Sim</option><option value="false">Não</option></select></Field>;
  if(field.type===5)return <Field>{field.name}{field.isRequired?' *':''}<select value={value} onChange={event=>onChange(event.target.value)}><option value="">Selecione...</option>{options.map(option=><option key={option} value={option}>{option}</option>)}</select></Field>;
  if(field.type===6)return <Field>{field.name}{field.isRequired?' *':''}<select multiple value={parseSelected(value)} onChange={event=>onChange(JSON.stringify(Array.from(event.currentTarget.selectedOptions,option=>option.value)))}>{options.map(option=><option key={option} value={option}>{option}</option>)}</select></Field>;
  if(field.type===7)return <Field $wide>{field.name}{field.isRequired?' *':''}<textarea value={value} onChange={event=>onChange(event.target.value)}/></Field>;
  if(field.type===10)return <Field>{field.name}{field.isRequired?' *':''}<select value={value} onChange={event=>onChange(event.target.value)}><option value="">Selecione...</option>{users.map(user=><option key={user.id} value={user.id}>{userDisplayLabel(user)}</option>)}</select></Field>;
  if(field.type===11)return <Field>{field.name}{field.isRequired?' *':''}<select value={value} onChange={event=>onChange(event.target.value)}><option value="">Selecione...</option>{teams.map(team=><option key={team.id} value={team.id}>{team.name}</option>)}</select></Field>;
  const inputType=field.type===2||field.type===8?'number':field.type===3?'date':field.type===9?'datetime-local':field.type===12?'url':'text';
  return <Field>{field.name}{field.isRequired?' *':''}<input type={inputType} min={field.type===8?'0':undefined} max={field.type===8?'100':undefined} step={field.type===2||field.type===8?'any':undefined} value={field.type===9&&value?value.slice(0,16):value} onChange={event=>onChange(event.target.value)}/></Field>;
}
