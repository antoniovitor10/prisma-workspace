import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, Check, Clock3, FolderCog, Globe, Plus, RotateCcw, Route, ShieldCheck, Tags, Trash2, UserPlus, Users, type LucideIcon } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useOutletContext, useSearchParams } from 'react-router-dom';
import styled from 'styled-components';
import { previewMode } from '../preview';
import { api } from '../services/api';
import type { ProjectSummary } from './Projects';
import { workNatureOptions, workTypeOptions } from './projectClassification';
import { projectMemberSuccessMessage, translateProjectHistoryKind } from './projectSettingsLabels';
import { ExternalPortalSettings } from '../features/portal/ExternalPortalSettings';
import { Page as BasePage } from '../components/PageLayout';
import { MethodSettingsPanel } from '../features/method-git/MethodSettingsPanel';
import { ActionButton } from '../components/ActionButton';
import { HelpButton } from '../features/help/HelpPanel';
import { EditGate } from '../features/access/EditGate';
import { projectRoleOptions, projectRoles } from '../features/access/roles';
import { useProjectAccess } from '../features/access/useAccess';

interface OrganizationMember { userId: string; name: string; role: number; isActive: boolean; }
interface TeamSummary { id: string; name: string; }
interface CatalogTag { id: string; name: string; color: string; }
interface ProjectHistory { id: string; actorId: string; kind: string; payload?: string; createdAt: string; }

const Page = styled(BasePage)`max-width:1280px;padding-top:24px;`;
/* Menu de categorias a esquerda e o conteudo da categoria escolhida a direita. Em tela
   estreita o menu vira uma faixa horizontal rolavel acima do conteudo: como coluna fixa ele
   comeria a largura que os formularios precisam. */
const Layout = styled.div`
  display:grid; grid-template-columns:216px minmax(0,1fr); gap:18px; align-items:start;
  /* Quebra antes de 900px: com a coluna do menu ocupando 216px, o grid interno de duas
     colunas (minimo de 300px na segunda) estouraria a largura entre 900 e ~1050px. */
  @media(max-width:1080px){grid-template-columns:1fr;}
`;
const Menu = styled.nav`
  position:sticky; top:96px; display:flex; flex-direction:column; gap:2px;
  @media(max-width:1080px){
    position:static; flex-direction:row; overflow-x:auto; padding-bottom:4px;
    scrollbar-width:thin; >button{flex:0 0 auto;}
  }
`;
const MenuItem = styled.button<{ $active: boolean }>`
  display:flex; align-items:center; gap:9px; min-height:38px; padding:0 11px; border:0;
  border-radius:${({theme})=>theme.radius.md}; background:${({theme,$active})=>$active?`color-mix(in srgb, ${theme.color.brand} 10%, transparent)`:'transparent'};
  color:${({theme,$active})=>$active?theme.color.brand:theme.color.textMuted};
  font-size:13.5px; font-weight:750; text-align:left; white-space:nowrap; cursor:pointer;
  &:hover{background:${({theme})=>theme.color.neutral[100]};}
  &:focus-visible{outline:2px solid ${({theme})=>theme.color.accentBlue};outline-offset:1px;}
  svg{flex:0 0 auto;}
`;
const Grid = styled.div`display:grid; grid-template-columns:minmax(0,1.15fr) minmax(300px,.85fr); gap:16px; @media(max-width:900px){grid-template-columns:1fr;}`;
const Section = styled.section`
  align-self:start;overflow:hidden;border:1px solid ${({theme})=>theme.color.border};border-radius:${({theme})=>theme.radius.card};background:${({theme})=>theme.color.surface};box-shadow:${({theme})=>theme.shadow.sm};
  >header{display:flex;align-items:center;gap:8px;min-height:54px;padding:0 17px;border-bottom:1px solid ${({theme})=>theme.color.border};background:${({theme})=>theme.color.surfaceSubtle};h2{font-size:14px;}small{margin-left:auto;color:${({theme})=>theme.color.textMuted};font-size:12px;}svg{color:${({theme})=>theme.color.brand};}}
`;
const Wide = styled(Section)`grid-column:1/-1;`;
const Form = styled.form`
  display:grid; grid-template-columns:1fr 1fr; gap:12px; padding:17px;
  label{display:grid; gap:5px; color:${({theme})=>theme.color.textMuted}; font-size:13px; font-weight:800;}
  label.wide{grid-column:1/-1;} input,textarea,select{width:100%;min-height:42px;padding:8px 11px;border:1px solid ${({theme})=>theme.color.border};border-radius:${({theme})=>theme.radius.md};background:${({theme})=>theme.color.surface};color:${({theme})=>theme.color.text};font:inherit;} textarea{min-height:98px;resize:vertical;}
  footer{grid-column:1/-1;display:flex;align-items:center;justify-content:flex-end;gap:9px;} @media(max-width:580px){grid-template-columns:1fr;label.wide,footer{grid-column:auto;}}
`;
const Button = styled.button<{ $danger?: boolean; $secondary?: boolean }>`
  display:inline-flex; min-height:34px; align-items:center; justify-content:center; gap:6px; padding:0 11px; border:1px solid ${({theme,$danger,$secondary})=>$danger?theme.color.danger:$secondary?theme.color.border:'transparent'}; border-radius:${({theme})=>theme.radius.md}; background:${({theme,$danger,$secondary})=>$danger?'transparent':$secondary?theme.color.surface:theme.color.brand}; color:${({theme,$danger,$secondary})=>$danger?theme.color.danger:$secondary?theme.color.text:theme.color.onBrand}; font-size:13px; font-weight:800; &:disabled{opacity:.5;}
`;
const List = styled.div`display:grid;`;
const Row = styled.div`display:grid; grid-template-columns:minmax(0,1fr) auto; gap:10px; align-items:center; min-height:52px; padding:9px 16px; border-bottom:1px solid ${({theme})=>theme.color.neutral[100]}; strong{display:block;font-size:13.5px;} small{color:${({theme})=>theme.color.textMuted};font-size:12px;} select{min-height:32px;border:1px solid ${({theme})=>theme.color.border};border-radius:${({theme})=>theme.radius.md};font-size:13px;}`;
const Chips = styled.div`display:flex;flex-wrap:wrap;gap:7px;padding:16px;`;
const Chip = styled.button<{ $on?: boolean; $color?: string }>`padding:5px 9px;border:1px solid ${({$color,theme})=>$color||theme.color.border};border-radius:999px;background:${({$on,$color})=>$on?($color||'#2563EB'):'transparent'};color:${({$on,$color,theme})=>$on?'white':($color||theme.color.textMuted)};font-size:13px;font-weight:750;`;
const InlineForm = styled.form`display:flex;flex-wrap:wrap;gap:8px;padding:14px 16px;border-top:1px solid ${({theme})=>theme.color.border};input,select{min-height:34px;padding:0 9px;border:1px solid ${({theme})=>theme.color.border};border-radius:${({theme})=>theme.radius.md};font-size:13px;}input{flex:1;min-width:160px;}input[type="checkbox"]{flex:0 0 16px;min-width:16px;max-width:16px;min-height:16px;width:16px;height:16px;padding:0;border:0;}`;
const SectionBody = styled.div`display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;padding:17px;p{flex:1 1 320px;margin:0;color:${({theme})=>theme.color.textMuted};font-size:13.5px;line-height:1.5;}`;
const Empty = styled.p`padding:18px;color:${({theme})=>theme.color.textMuted};font-size:13px;text-align:center;`;
const CheckboxLabel = styled.label`display:flex;align-items:center;gap:6px;line-height:1.2;white-space:nowrap;color:${({theme})=>theme.color.textMuted};font-size:13px;font-weight:800;input{width:16px;height:16px;margin:0;flex:0 0 auto;accent-color:${({theme})=>theme.color.brand};};`;
const History = styled.div`display:grid;max-height:330px;overflow:auto;`;
const Event = styled.div`padding:11px 16px;border-bottom:1px solid ${({theme})=>theme.color.neutral[100]};font-size:13px;strong{display:block;margin-bottom:3px;}small{color:${({theme})=>theme.color.textMuted};}`;
const ActionError = styled.div`grid-column:1/-1;padding:11px 14px;border:1px solid ${({theme})=>theme.color.danger};border-radius:${({theme})=>theme.radius.md};background:${({theme})=>theme.color.surface};color:${({theme})=>theme.color.danger};font-size:13px;font-weight:700;`;
const ActionSuccess = styled.p`margin:0;padding:0 16px 14px;color:${({theme})=>theme.color.success};font-size:13px;font-weight:700;`;
const MemberActions = styled.div`display:flex;align-items:center;gap:7px;`;
const EffectiveRole = styled.span`
  display:inline-flex;min-height:32px;align-items:center;gap:6px;padding:0 9px;border:1px solid ${({theme})=>theme.color.border};
  border-radius:${({theme})=>theme.radius.md};background:${({theme})=>theme.color.neutral[50]};color:${({theme})=>theme.color.text};font-size:12px;font-weight:750;
  svg{color:${({theme})=>theme.color.brand};}small{margin-left:1px;font-size:11px;font-weight:600;}
`;

/** Ordem em que as categorias aparecem no menu. A chave vai para a URL. */
const categorias: readonly [string, string, LucideIcon][] = [
  ['geral', 'Geral', FolderCog],
  ['pessoas', 'Pessoas e equipes', Users],
  ['classificacao', 'Classificação', Tags],
  ['fluxo', 'Fluxo de trabalho', Route],
  ['portal', 'Portal externo', Globe],
  ['historico', 'Histórico', Clock3],
];
const chavesValidas = new Set(categorias.map(([chave])=>chave));

const statusOptions = [[1,'Planejamento'],[2,'Ativo'],[3,'Pausado'],[4,'Concluído'],[5,'Cancelado']] as const;
// Só o Administrador da organização não é limitado pelo papel no projeto.
const unlimitedRoleLabels = new Map([[1,'Administrador']]);
const fieldTypes = [[1,'Texto'],[2,'Número'],[3,'Data'],[4,'Sim/não'],[5,'Seleção'],[6,'Seleção múltipla'],[7,'Texto longo'],[8,'Percentual'],[9,'Data e hora'],[10,'Usuário'],[11,'Equipe'],[12,'URL']] as const;

export function ProjectSettings() {
  const { project } = useOutletContext<{project: ProjectSummary}>();
  const queryClient = useQueryClient();
  const methodAvailability = useQuery({ queryKey: ['method-availability'], queryFn: () => api.getSetupStatus(),
    enabled: !previewMode, staleTime: 60_000, retry: false });
  const methodEnabled = methodAvailability.data?.methodEnabled === true;
  const methodBoards = useQuery<{ id: string; name: string; projectId: string }[]>({ queryKey: ['method-boards', project.id],
    queryFn: () => api.getBoards(), enabled: methodEnabled, staleTime: 30_000 });
  const [savedAt, setSavedAt] = useState('');
  const [form, setForm] = useState({
    name: project.name, description: project.description ?? '', ownerId: project.ownerId ?? '',
    startDate: project.startDate ?? '', dueDate: project.dueDate ?? '', status: project.status ?? 2,
    methodology: project.methodology ?? 1, nature: project.nature ?? 0, workType: project.workType ?? 0,
    tagIds: project.tags?.map(tag=>tag.id) ?? [] as string[],
  });
  // A categoria vive na URL para que o botao voltar funcione e o link possa ser enviado
  // apontando direto para a secao, em vez de pedir "procura em configuracoes".
  const [searchParams, setSearchParams] = useSearchParams();
  const pedida = searchParams.get('secao') ?? '';
  const secao = pedida === 'metodo' && methodEnabled ? 'metodo' : chavesValidas.has(pedida) ? pedida : 'geral';
  const irPara = (chave: string) => {
    const proximos = new URLSearchParams(searchParams);
    proximos.set('secao', chave);
    setSearchParams(proximos, { replace: true });
  };

  const [member, setMember] = useState({userId:'',role:2});
  const [memberFeedback, setMemberFeedback] = useState('');
  const [field, setField] = useState({name:'',type:1,isRequired:false,options:''});

  const membersQuery = useQuery<OrganizationMember[]>({queryKey:['organization','members'],queryFn:()=>api.getOrganizationMembers(),enabled:!previewMode});
  const tagsQuery = useQuery<CatalogTag[]>({queryKey:['tags'],queryFn:()=>api.getTags(),enabled:!previewMode,initialData:previewMode?project.tags??[]:undefined});
  const teamsQuery = useQuery<TeamSummary[]>({queryKey:['teams'],queryFn:()=>api.getTeams(),enabled:!previewMode,initialData:previewMode?project.teams:undefined});
  const historyQuery = useQuery<ProjectHistory[]>({queryKey:['project-history',project.id],queryFn:()=>api.getProjectHistory(project.id),enabled:!previewMode});
  const organizationMembers = useMemo(()=>new Map(membersQuery.data?.map(item=>[item.userId,item])??[]),[membersQuery.data]);
  const memberNames = useMemo(()=>new Map(membersQuery.data?.map(item=>[item.userId,item.name])??[]),[membersQuery.data]);
  const access = useProjectAccess(project.id);
  const [actionError,setActionError] = useState('');
  const clearActionError = () => setActionError('');
  const reportActionError = (error: unknown) => setActionError(error instanceof Error && error.message ? error.message : 'Não foi possível concluir a alteração. Tente novamente.');

  useEffect(()=>{
    const fallbackOwner=project.ownerId||project.members?.find(item=>item.role===5)?.userId||membersQuery.data?.find(item=>item.isActive)?.userId||'';
    setForm({name:project.name,description:project.description??'',ownerId:fallbackOwner,startDate:project.startDate??'',dueDate:project.dueDate??'',status:project.status??2,methodology:project.methodology??1,nature:project.nature??0,workType:project.workType??0,tagIds:project.tags?.map(tag=>tag.id)??[]});
  },[project,membersQuery.data]);

  const refresh=async()=>Promise.all([
    queryClient.invalidateQueries({queryKey:['project',project.id]}),
    queryClient.invalidateQueries({queryKey:['projects']}),
    queryClient.invalidateQueries({queryKey:['project-history',project.id]}),
  ]);
  const save=useMutation({
    mutationFn:()=>previewMode?Promise.resolve():api.updateProjectDetails(project.id,{...form,description:form.description||null,startDate:form.startDate||null,dueDate:form.dueDate||null,settingsJson:project.settingsJson??null}),
    onMutate:async()=>{
      clearActionError();
      await queryClient.cancelQueries({queryKey:['project',project.id]});
      const previous=queryClient.getQueryData<ProjectSummary>(['project',project.id]);
      queryClient.setQueryData<ProjectSummary>(['project',project.id],current=>current?{...current,...form,description:form.description||undefined}:current);
      return {previous};
    },
    onSuccess:async()=>{clearActionError();setSavedAt(new Date().toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'}));await refresh();},
    onError:(error,_variables,context)=>{
      if(context?.previous)queryClient.setQueryData(['project',project.id],context.previous);
      reportActionError(error);
    },
  });
  const lifecycle=useMutation({mutationFn:(archive:boolean)=>previewMode?Promise.resolve():archive?api.archiveProject(project.id):api.reactivateProject(project.id),onMutate:clearActionError,onSuccess:async()=>{clearActionError();await refresh();},onError:reportActionError});
  const saveMember=useMutation({
    mutationFn:(value:{userId:string;role:number})=>api.setProjectMember(project.id,value.userId,value.role),
    onMutate:async(value)=>{
      clearActionError();setMemberFeedback('');
      await queryClient.cancelQueries({queryKey:['project',project.id]});
      const previous=queryClient.getQueryData<ProjectSummary>(['project',project.id]);
      queryClient.setQueryData<ProjectSummary>(['project',project.id],current=>current?{...current,members:current.members?.map(item=>item.userId===value.userId?{...item,role:value.role}:item)}:current);
      return {previous};
    },
    onSuccess:async(_data,value)=>{clearActionError();setMemberFeedback(projectMemberSuccessMessage(project.members?.some(item=>item.userId===value.userId)??false));await refresh();},
    onError:(error,_value,context)=>{if(context?.previous)queryClient.setQueryData(['project',project.id],context.previous);setMemberFeedback('');reportActionError(error);},
  });
  const removeMember=useMutation({mutationFn:(userId:string)=>api.removeProjectMember(project.id,userId),onMutate:clearActionError,onSuccess:async()=>{clearActionError();await refresh();},onError:reportActionError});
  const setTeam=useMutation({mutationFn:({teamId,on}:{teamId:string;on:boolean})=>on?api.addProjectTeam(project.id,teamId):api.removeProjectTeam(project.id,teamId),onMutate:clearActionError,onSuccess:async()=>{clearActionError();await refresh();},onError:reportActionError});
  const saveField=useMutation({mutationFn:()=>api.saveProjectCustomField(project.id,null,{name:field.name,type:field.type,isRequired:field.isRequired,optionsJson:field.type===5||field.type===6?JSON.stringify(field.options.split(',').map(value=>value.trim()).filter(Boolean)):null,position:(project.customFields?.length??0)*100}),onMutate:clearActionError,onSuccess:async()=>{clearActionError();setField({name:'',type:1,isRequired:false,options:''});await refresh();},onError:reportActionError});
  const disableField=useMutation({mutationFn:(id:string)=>api.deleteProjectCustomField(project.id,id),onMutate:clearActionError,onSuccess:async()=>{clearActionError();await refresh();},onError:reportActionError});
  const submit=(event:FormEvent)=>{event.preventDefault();if(form.ownerId)save.mutate();};
  const submitMember=(event:FormEvent)=>{event.preventDefault();if(member.userId){saveMember.mutate(member);setMember({userId:'',role:2});}};
  const submitField=(event:FormEvent)=>{event.preventDefault();if(field.name.trim())saveField.mutate();};

  return <Page><Layout>
    {actionError&&<ActionError role="alert">{actionError}</ActionError>}
    <Menu aria-label="Categorias de configuração">
      {categorias.map(([chave, rotulo, Icone]) => (
        <MenuItem
          key={chave}
          type="button"
          $active={secao === chave}
          aria-current={secao === chave ? 'true' : undefined}
          onClick={()=>irPara(chave)}
        >
          <Icone size={15}/>{rotulo}
        </MenuItem>
      ))}
      {methodEnabled && <MenuItem type="button" $active={secao === 'metodo'} aria-current={secao === 'metodo' ? 'true' : undefined}
        onClick={() => irPara('metodo')}>Integrações</MenuItem>}
    </Menu>

    <Grid>
    {secao === 'metodo' && <div style={{ gridColumn: '1 / -1', minWidth: 0 }}>
      <MethodSettingsPanel key={project.id} projectId={project.id}
        boards={methodBoards.data?.filter(board => board.projectId === project.id) ?? []} />
    </div>}
    {secao==='geral'&&<>
    <Section><header><FolderCog size={16}/><h2>Dados do projeto</h2>{savedAt&&<small>Salvo às {savedAt}</small>}</header>
      <EditGate allowed={access.canManageProject}><Form onSubmit={submit}>
        <label className="wide">Nome<input required value={form.name} onChange={e=>setForm({...form,name:e.target.value})}/></label>
        <label className="wide">Descrição<textarea value={form.description} onChange={e=>setForm({...form,description:e.target.value})}/></label>
        <label>Responsável<select aria-label="Responsável" required value={form.ownerId} onChange={e=>setForm({...form,ownerId:e.target.value})}><option value="">Selecione...</option>{membersQuery.data?.filter(item=>item.isActive).map(item=><option key={item.userId} value={item.userId}>{item.name}</option>)}</select></label>
        <label>Status{project.isArchived
          ?<select aria-label="Status do projeto" value={0} disabled title="Reative o projeto em Ciclo de vida para alterar o status"><option value={0}>Arquivado</option></select>
          :<select aria-label="Status do projeto" value={form.status} onChange={e=>setForm({...form,status:Number(e.target.value)})}>{statusOptions.map(([id,label])=><option key={id} value={id}>{label}</option>)}</select>}</label>
        <label>Natureza<select required aria-label="Natureza" value={form.nature} onChange={e=>setForm({...form,nature:Number(e.target.value)})}><option value={0} disabled>Selecione...</option>{workNatureOptions.map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
        <label>Tipo de Trabalho<select required aria-label="Tipo de Trabalho" value={form.workType} onChange={e=>setForm({...form,workType:Number(e.target.value)})}><option value={0} disabled>Selecione...</option>{workTypeOptions.map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
        <label>Data de início<input type="date" value={form.startDate} onChange={e=>setForm({...form,startDate:e.target.value})}/></label>
        <label>Prazo<input type="date" min={form.startDate||undefined} value={form.dueDate} onChange={e=>setForm({...form,dueDate:e.target.value})}/></label>
        <footer>{save.error&&<small>{(save.error as Error).message}</small>}<Button as={ActionButton} type="submit" disabled={!form.ownerId||!form.nature||!form.workType} loading={save.isPending} loadingLabel="Salvando alterações"><Check size={13}/>Salvar alterações</Button></footer>
      </Form></EditGate>
    </Section>
    <Section><header><Archive size={16}/><h2>Ciclo de vida</h2></header><div style={{padding:17}}><p style={{fontSize:13.5,color:'#64748b',lineHeight:1.6,marginBottom:14}}>Arquivar preserva tarefas, horas, sprints e histórico. O projeto pode ser reativado depois.</p><EditGate allowed={access.canArchiveProject}>{project.isArchived?<Button as={ActionButton} loading={lifecycle.isPending} loadingLabel="Reativando projeto" onClick={()=>lifecycle.mutate(false)}><RotateCcw size={13}/>Reativar projeto</Button>:<Button as={ActionButton} $danger loading={lifecycle.isPending} loadingLabel="Arquivando projeto" onClick={()=>lifecycle.mutate(true)}><Archive size={13}/>Arquivar projeto</Button>}</EditGate></div></Section>
    </>}

    {secao==='pessoas'&&<>
    <Wide><header><Users size={16}/><h2>Membros e papéis</h2><HelpButton target="projectPeople" label="Ajuda sobre acesso ao projeto" /><small>{project.members?.length??0} pessoa(s)</small></header><EditGate allowed={access.canManageProject}><List>{project.members?.map(item=>{
      const name=memberNames.get(item.userId)??item.userId;
      const organizationRole=organizationMembers.get(item.userId)?.role;
      const inheritedAdminLabel=organizationRole?unlimitedRoleLabels.get(organizationRole):undefined;
      const isOwner=item.userId===project.ownerId;
      return <Row key={item.userId}><div><strong>{name}</strong><small>{isOwner?'Responsável principal':inheritedAdminLabel?`Acesso administrativo herdado do perfil ${inheritedAdminLabel}`:'Membro do projeto'}</small></div><MemberActions>
        {isOwner?<EffectiveRole title="O responsável principal é Gestor no projeto, dentro do que o perfil geral permite"><ShieldCheck size={13}/>Gestor <small>responsável</small></EffectiveRole>
          :inheritedAdminLabel?<EffectiveRole title={`O perfil ${inheritedAdminLabel} da organização concede administração do projeto`}><ShieldCheck size={13}/>Administrador <small>pela organização</small></EffectiveRole>
          :<select aria-label={`Papel de ${name}`} disabled={saveMember.isPending} aria-busy={saveMember.isPending&&saveMember.variables?.userId===item.userId} value={item.role} onChange={e=>saveMember.mutate({userId:item.userId,role:Number(e.target.value)})}>{projectRoleOptions(item.role).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select>}
        {!isOwner&&<Button as={ActionButton} $danger disabled={removeMember.isPending&&removeMember.variables!==item.userId} loading={removeMember.isPending&&removeMember.variables===item.userId} loadingLabel={`Removendo ${name}`} aria-label={`Remover ${name}`} onClick={()=>removeMember.mutate(item.userId)}><Trash2 size={12}/></Button>}
      </MemberActions></Row>;
    })}{!project.members?.length&&<Empty>Nenhum membro adicional.</Empty>}</List><InlineForm onSubmit={submitMember}><select aria-label="Adicionar membro" required value={member.userId} onChange={e=>setMember({...member,userId:e.target.value})}><option value="">Adicionar membro...</option>{membersQuery.data?.filter(item=>item.isActive&&!project.members?.some(current=>current.userId===item.userId)).map(item=><option key={item.userId} value={item.userId}>{item.name}</option>)}</select><select aria-label="Papel do novo membro" value={member.role} onChange={e=>setMember({...member,role:Number(e.target.value)})}>{projectRoles.map(([id,label])=><option key={id} value={id}>{label}</option>)}</select><Button as={ActionButton} type="submit" loading={saveMember.isPending&&!project.members?.some(current=>current.userId===saveMember.variables?.userId)} loadingLabel="Adicionando membro"><UserPlus size={13}/>Adicionar</Button></InlineForm>{memberFeedback&&<ActionSuccess role="status" aria-live="polite">{memberFeedback}</ActionSuccess>}</EditGate></Wide>
    <Section><header><Users size={16}/><h2>Equipes</h2><small>Salvo automaticamente ao marcar</small></header><EditGate allowed={access.canManageProject}><List>{teamsQuery.data?.map(team=>{const on=project.teams.some(item=>item.id===team.id);return <Row key={team.id}><div><strong>{team.name}</strong><small>{on?'Associada ao projeto':'Disponível'}</small></div><label style={{fontSize:13}}><input type="checkbox" checked={on} onChange={e=>setTeam.mutate({teamId:team.id,on:e.target.checked})}/>Usar no projeto</label></Row>})}</List></EditGate></Section>
    </>}

    {secao==='classificacao'&&<EditGate allowed={access.canManageProject}>
    <Section><header><Tags size={16}/><h2>Etiquetas do projeto</h2></header><Chips>{tagsQuery.data?.map(tag=><Chip type="button" key={tag.id} $on={form.tagIds.includes(tag.id)} $color={tag.color} onClick={()=>setForm({...form,tagIds:form.tagIds.includes(tag.id)?form.tagIds.filter(id=>id!==tag.id):[...form.tagIds,tag.id]})}>{tag.name}</Chip>)}</Chips><Empty>As etiquetas selecionadas são salvas junto com os dados gerais.</Empty></Section>
    <Section><header><Plus size={16}/><h2>Campos personalizados</h2></header><List>{project.customFields?.filter(item=>item.isActive).map(item=><Row key={item.id}><div><strong>{item.name}</strong><small>{fieldTypes.find(([id])=>id===item.type)?.[1]}{item.isRequired?' · obrigatório':''}</small></div><Button as={ActionButton} $danger aria-label="Desativar campo" loading={disableField.isPending&&disableField.variables===item.id} loadingLabel={`Desativando ${item.name}`} onClick={()=>disableField.mutate(item.id)}><Trash2 size={12}/></Button></Row>)}{!project.customFields?.some(item=>item.isActive)&&<Empty>Nenhum campo personalizado.</Empty>}</List><InlineForm onSubmit={submitField}><input required placeholder="Nome do campo" value={field.name} onChange={e=>setField({...field,name:e.target.value})}/><select aria-label="Tipo do campo personalizado" value={field.type} onChange={e=>setField({...field,type:Number(e.target.value)})}>{fieldTypes.map(([id,label])=><option key={id} value={id}>{label}</option>)}</select>{(field.type===5||field.type===6)&&<input required placeholder="Opções separadas por vírgula" value={field.options} onChange={e=>setField({...field,options:e.target.value})}/>}<CheckboxLabel><input type="checkbox" checked={field.isRequired} onChange={e=>setField({...field,isRequired:e.target.checked})}/>Obrigatório</CheckboxLabel><Button as={ActionButton} type="submit" loading={saveField.isPending} loadingLabel="Criando campo"><Plus size={13}/>Criar</Button></InlineForm></Section>
    </EditGate>}

    {secao==='fluxo'&&<>
    <Wide><header><Route size={16}/><h2>Colunas dos quadros</h2></header><SectionBody><p>Cada quadro possui suas próprias colunas. Abra o Kanban para criar, editar, ordenar ou excluir uma coluna.</p><Button as={Link} $secondary to={`/projects/${project.id}/boards`}>Configurar colunas no Kanban</Button></SectionBody></Wide>
    </>}

    {secao==='portal'&&<>
    <EditGate allowed={access.canManageProject}><ExternalPortalSettings project={project}/></EditGate>
    </>}

    {secao==='historico'&&<>
    <Section><header><Clock3 size={16}/><h2>Histórico do projeto</h2></header><History>{historyQuery.data?.map(item=><Event key={item.id}><strong>{translateProjectHistoryKind(item.kind)}</strong><small>{new Date(item.createdAt).toLocaleString('pt-BR')} · {memberNames.get(item.actorId)??item.actorId}</small></Event>)}{!historyQuery.data?.length&&<Empty>Nenhuma alteração administrativa registrada.</Empty>}</History></Section>
    </>}
    </Grid>
  </Layout></Page>;
}
