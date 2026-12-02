import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Building2,
  ChevronDown,
  CircleHelp,
  Clock,
  LogOut,
  Menu,
  Moon,
  Plus,
  Search,
  Settings,
  Square,
  Sun,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import styled from 'styled-components';
import { ActionButton } from '../components/ActionButton';
import { BrandMark } from '../components/BrandMark';
import { GlobalSearchDialog, QuickCreateDialog } from '../components/GlobalActions';
import { DEFAULT_CREATE_KINDS, KIND_COLORS, KIND_ICONS } from '../components/WorkItemKindSelector';
import { WorkItemKind, kindMeta } from '../features/workItems/workItemKinds';
import { NotificationCenter } from '../features/notifications/NotificationCenter';
import { useOrganization, type OrganizationSummary } from '../features/organizations/OrganizationState';
import { NewOrganizationDialog } from '../features/organizations/NewOrganizationDialog';
import { visibleNavEntries } from './navigation';
import { useOrganizationAccess, useProjectAccess } from '../features/access/useAccess';
import { previewMode } from '../preview';
import { api } from '../services/api';
import { useThemeMode } from '../styles/ThemeMode';
import { MyTimeDialog } from '../features/time/MyTimeDialog';
import { formatClock } from '../features/time/myTime';
import { useActiveTimer } from '../features/time/useActiveTimer';
import { PageHelpButton } from '../features/help/PageHelpButton';

/* ─── layout ─── */

const Bar = styled.header`
  position: relative;
  z-index: 20;
  display: flex;
  height: 64px;
  align-items: center;
  gap: 6px;
  padding: 0 clamp(12px, 2vw, 28px);
  border-bottom: 1px solid ${({ theme }) => theme.color.border};
  background: color-mix(in srgb, ${({ theme }) => theme.color.surface} 92%, transparent);
  backdrop-filter: blur(18px);

  &::before {
    content: '';
    position: absolute;
    inset: 0 0 auto;
    height: 2px;
    background: ${({ theme }) => theme.color.gradient};
  }

  @media (max-width: 640px) { padding: 0 10px; }
`;

const BrandLink = styled(Link)`
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 0 0 auto;
  margin-right: 12px;
  color: ${({ theme }) => theme.color.text};
  font-family: ${({ theme }) => theme.font.display};
  font-size: 14px;
  font-weight: 800;
  white-space: nowrap;
  text-decoration: none;

  > .label em {
    font-style: normal;
    font-weight: 500;
    color: ${({ theme }) => theme.color.textMuted};
  }
`;

const ThemeButton = styled.button`
  display: grid;
  width: 34px;
  height: 34px;
  place-items: center;
  border-radius: ${({ theme }) => theme.radius.md};
  color: ${({ theme }) => theme.color.textMuted};
  border: 1px solid ${({ theme }) => theme.color.border};
  background: ${({ theme }) => theme.color.surface};

  &:hover {
    color: ${({ theme }) => theme.color.text};
    border-color: ${({ theme }) => theme.color.accentBlue};
  }
`;

/* ─── nav global (desktop) — D88 ─── */

const Nav = styled.nav`
  display: flex;
  align-items: center;
  gap: 2px;
  min-width: 0;
  flex: 0 0 auto;

  @media (max-width: 768px) { display: none; }
`;

const NavItem = styled(NavLink)`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 34px;
  padding: 0 9px;
  border-radius: ${({ theme }) => theme.radius.md};
  color: ${({ theme }) => theme.color.textMuted};
  font-size: 13px;
  font-weight: 750;
  text-decoration: none;
  white-space: nowrap;

  > svg { flex: 0 0 auto; }

  &:hover {
    background: ${({ theme }) => theme.color.neutral[100]};
    color: ${({ theme }) => theme.color.text};
  }

  &.active {
    background: ${({ theme }) => `color-mix(in srgb, ${theme.color.brand} 10%, transparent)`};
    color: ${({ theme }) => theme.color.brand};
    font-weight: 800;
  }

`;

const Spacer = styled.div`flex: 1;`;

/* ─── utilitários ─── */

const SearchButton = styled.button`
  display: flex;
  width: min(360px, 36vw);
  flex: 0 1 360px;
  min-width: 34px;
  align-items: center;
  gap: 8px;
  min-height: 38px;
  padding: 0 10px;
  border: 1px solid ${({ theme }) => theme.color.border};
  border-radius: ${({ theme }) => theme.radius.md};
  background: ${({ theme }) => theme.color.surfaceSubtle};
  color: ${({ theme }) => theme.color.textMuted};
  font-size: 13px;
  text-align: left;

  span { min-width: 0; flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  kbd {
    padding: 2px 5px;
    border: 1px solid ${({ theme }) => theme.color.border};
    border-radius: ${({ theme }) => theme.radius.sm};
    background: ${({ theme }) => theme.color.surface};
    font-size: 11px;
    font-weight: 800;
  }

  &:hover { border-color: ${({ theme }) => theme.color.borderStrong}; box-shadow: ${({ theme }) => theme.shadow.sm}; }
`;

const OrganizationPicker = styled.label`
  display: flex;
  flex: 0 0 auto;
  min-width: 0;
  align-items: center;
  gap: 6px;
  color: ${({ theme }) => theme.color.textMuted};

  select {
    width: min(190px, 16vw);
    min-height: 32px;
    padding: 0 26px 0 8px;
    border: 1px solid ${({ theme }) => theme.color.border};
    border-radius: ${({ theme }) => theme.radius.md};
    background: ${({ theme }) => theme.color.surface};
    color: ${({ theme }) => theme.color.text};
    font-size: 13px;
    font-weight: 750;
  }

  @media (max-width: 600px) {
    position: relative;
    display: grid;
    width: 34px;
    height: 34px;
    flex: 0 0 34px;
    place-items: center;
    border: 1px solid ${({ theme }) => theme.color.border};
    border-radius: ${({ theme }) => theme.radius.md};
    background: ${({ theme }) => theme.color.surface};

    svg {
      display: block;
      pointer-events: none;
    }

    select {
      position: absolute;
      inset: 0;
      width: 34px;
      min-height: 32px;
      cursor: pointer;
      opacity: 0;
    }

    &:focus-within {
      border-color: ${({ theme }) => theme.color.accentBlue};
      box-shadow: 0 0 0 3px color-mix(in srgb, ${({ theme }) => theme.color.accentBlue} 18%, transparent);
    }
  }
`;

const Primary = styled.button`
  display: inline-flex;
  min-height: 38px;
  align-items: center;
  gap: 6px;
  padding: 0 11px;
  border-radius: ${({ theme }) => theme.radius.md};
  background: ${({ theme }) => theme.color.gradient};
  color: ${({ theme }) => theme.color.onBrand};
  font-size: 13px;
  font-weight: 800;
  white-space: nowrap;

  box-shadow: 0 6px 16px rgba(79,70,229,.2);
  &:hover { transform: translateY(-1px); box-shadow: 0 9px 20px rgba(219,39,119,.24); }
`;


const ActiveTimer = styled.button`
  display: flex;
  max-width: 220px;
  min-height: 32px;
  align-items: center;
  gap: 6px;
  padding: 0 9px;
  border: 1px solid ${({ theme }) => theme.color.danger};
  border-radius: ${({ theme }) => theme.radius.md};
  background: ${({ theme }) =>
    `color-mix(in srgb, ${theme.color.danger} 7%, ${theme.color.surface})`};
  color: ${({ theme }) => theme.color.danger};
  font-size: 13px;
  font-weight: 800;

  span { max-width: 90px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  @media (max-width: 520px) { display: none; }
`;

/**
 * A barra se compacta pelo espaço dela, não pela janela: dentro de um projeto o menu lateral ocupa parte da
 * largura. Organização e cronômetro só existem para quem os usa, então o limite considera a presença deles.
 */
const TopBar = styled(Bar)<{ $organizations: boolean; $timer: boolean }>`
  container: topbar / inline-size;

  /* Preserva os rótulos e recupera espaço ocultando ícones e encolhendo a busca. */
  @container topbar (max-width: ${({ $organizations, $timer }) => 1120 + ($organizations ? 225 : 0) + ($timer ? 230 : 0)}px) {
    ${BrandLink} > .label { display: none; }
    ${NavItem} > svg { display: none; }
    ${SearchButton} { width: 34px; min-width: 34px; flex: 0 0 34px; span, kbd { display: none; } }
    ${OrganizationPicker} > svg { display: none; }
    ${OrganizationPicker} select { width: 110px; }
    ${ActiveTimer} span { display: none; }
  }

  /* Antes do menu mobile, cada destino vira um ícone com nome acessível e tooltip. */
  @container topbar (max-width: ${({ $organizations, $timer }) => 900 + ($organizations ? 125 : 0) + ($timer ? 130 : 0)}px) {
    ${NavItem} { width: 34px; justify-content: center; padding: 0; }
    ${NavItem} > svg { display: block; }
    ${NavItem} > .nav-label { display: none; }
    ${Primary} { padding: 0 9px; span { display: none; } }
  }

  @media (max-width: 600px) {
    ${OrganizationPicker} > svg { display: block; }
    ${OrganizationPicker} select { width: 34px; }
  }
`;

/* ─── mobile menu button ─── */

const HamburgerButton = styled.button`
  display: none;
  width: 34px;
  height: 34px;
  place-items: center;
  border-radius: ${({ theme }) => theme.radius.md};
  color: ${({ theme }) => theme.color.textMuted};
  flex: 0 0 auto;

  &:hover { background: ${({ theme }) => theme.color.neutral[100]}; color: ${({ theme }) => theme.color.text}; }

  @media (max-width: 768px) { display: grid; }
`;

/* ─── mobile menu overlay ─── */

const MobileOverlay = styled.div`
  position: fixed;
  inset: 64px 0 0 0;
  z-index: 29;
  background: rgba(15, 23, 42, 0.25);
`;

const MobileMenu = styled.div`
  position: absolute;
  inset: 0 0 auto 0;
  padding: 12px 16px 20px;
  background: ${({ theme }) => theme.color.surface};
  border-bottom: 1px solid ${({ theme }) => theme.color.border};
  box-shadow: ${({ theme }) => theme.shadow.lg};
  display: flex;
  flex-direction: column;
  gap: 2px;
`;

const MobileNavItem = styled(NavLink)`
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 42px;
  padding: 0 10px;
  border-radius: ${({ theme }) => theme.radius.md};
  color: ${({ theme }) => theme.color.text};
  font-size: 14px;
  font-weight: 700;
  text-decoration: none;

  &:hover { background: ${({ theme }) => theme.color.neutral[100]}; }
  &.active {
    background: ${({ theme }) =>
      `color-mix(in srgb, ${theme.color.brand} 10%, transparent)`};
    color: ${({ theme }) => theme.color.brand};
  }
`;

const CreateWrap = styled.div`
  position: relative;
`;

const CreateKindDropdown = styled.div`
  position: absolute;
  right: 0;
  top: calc(100% + 6px);
  z-index: 50;
  min-width: 200px;
  padding: 6px;
  border: 1px solid ${({ theme }) => theme.color.border};
  border-radius: ${({ theme }) => theme.radius.lg};
  background: ${({ theme }) => theme.color.surface};
  box-shadow: ${({ theme }) => theme.shadow.lg};
`;

const KindDropItem = styled.button`
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 8px 10px;
  border: 0;
  border-radius: ${({ theme }) => theme.radius.md};
  background: transparent;
  color: ${({ theme }) => theme.color.text};
  font-size: 13.5px;
  text-align: left;
  cursor: pointer;

  &:hover,
  &:focus-visible {
    background: ${({ theme }) => theme.color.neutral[100]};
    outline: none;
  }

  > span {
    display: grid;
    width: 26px;
    height: 26px;
    place-items: center;
    border-radius: ${({ theme }) => theme.radius.md};
    flex-shrink: 0;
  }

  strong {
    display: block;
    font-size: 13px;
    font-weight: 700;
  }
`;

/* ─── account dropdown ─── */

const AccountWrap = styled.div`
  position: relative;
`;

const Avatar = styled.button`
  display: grid;
  width: 32px;
  height: 32px;
  place-items: center;
  border-radius: ${({ theme }) => theme.radius.pill};
  background: ${({ theme }) => theme.color.gradient};
  color: ${({ theme }) => theme.color.onBrand};
  font-size: 12px;
  font-weight: 900;
  cursor: pointer;
  flex: 0 0 auto;
`;

const AccountDropdown = styled.div`
  position: absolute;
  right: 0;
  top: calc(100% + 6px);
  z-index: 50;
  min-width: 180px;
  padding: 6px;
  border: 1px solid ${({ theme }) => theme.color.border};
  border-radius: ${({ theme }) => theme.radius.lg};
  background: ${({ theme }) => theme.color.surface};
  box-shadow: ${({ theme }) => theme.shadow.lg};
`;

const DropItem = styled.button`
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-height: 36px;
  padding: 0 10px;
  border-radius: ${({ theme }) => theme.radius.md};
  color: ${({ theme }) => theme.color.text};
  font-size: 13.5px;
  font-weight: 700;
  text-align: left;
  &:hover { background: ${({ theme }) => theme.color.neutral[100]}; }
`;

const DropDivider = styled.div`
  height: 1px;
  margin: 4px 0;
  background: ${({ theme }) => theme.color.border};
`;

/* ─── toast ─── */

const Toast = styled.div`
  position: fixed;
  right: 18px;
  bottom: 18px;
  z-index: 80;
  max-width: min(420px, calc(100vw - 36px));
  padding: 12px 15px;
  border-left: 4px solid ${({ theme }) => theme.color.success};
  border-radius: ${({ theme }) => theme.radius.md};
  background: ${({ theme }) => theme.color.surface};
  color: ${({ theme }) => theme.color.text};
  box-shadow: ${({ theme }) => theme.shadow.lg};
  font-size: 13.5px;
  font-weight: 700;
`;

/* ─── types ─── */

/* ─── component ─── */

export function Topbar() {
  const location = useLocation();
  const navigate = useNavigate();
  const { organizations, current, switchOrganization } = useOrganization();
  const queryClient = useQueryClient();
  const { mode, toggleMode } = useThemeMode();

  const [searchOpen, setSearchOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [kindMenuOpen, setKindMenuOpen] = useState(false);
  const [createKind, setCreateKind] = useState<number>(WorkItemKind.Task);
  const [toast, setToast] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [newOrganizationOpen, setNewOrganizationOpen] = useState(false);
  const [myTimeOpen, setMyTimeOpen] = useState(false);
  const organizationCreation = useQuery({
    queryKey: ['organizations', 'creation'],
    queryFn: () => api.getOrganizationCreation(),
    enabled: !previewMode,
    staleTime: 5 * 60_000,
  });

  const menuRef = useRef<HTMLDivElement>(null);
  const accountRef = useRef<HTMLDivElement>(null);
  const createRef = useRef<HTMLDivElement>(null);
  const hamburgerRef = useRef<HTMLButtonElement>(null);
  const avatarRef = useRef<HTMLButtonElement>(null);
  const firstMenuLinkRef = useRef<HTMLAnchorElement>(null);

  /* permissions (same logic as former Sidebar) */
  const access = useQuery<{ role: number; allowedPermissions: number[] }>({
    queryKey: ['organization', 'access'],
    queryFn: () => api.getOrganizationAccess(),
    enabled: !previewMode,
    initialData: previewMode
      ? { role: 1, allowedPermissions: [1, 10, 12, 13, 14] }
      : undefined,
  });
  const role = access.data?.role ?? current.role;
  const allowed = access.data?.allowedPermissions ?? [];
  const canUseWorkspace = role !== 8;
  const canConfigure = allowed.some((p) => [12, 13, 14].includes(p));
  // Fonte única (D88): cabeçalho desktop e hambúrguer mobile nunca divergem.
  const navItems = visibleNavEntries({ role, allowed });

  const currentProjectId = location.pathname.match(/^\/projects\/([^/]+)/)?.[1];
  // Perfil geral permite criar e, dentro de um projeto, o papel nele também.
  const organizationAccess = useOrganizationAccess();
  const projectAccess = useProjectAccess(currentProjectId);
  const canCreateItem = organizationAccess.canCreateTasks && (!currentProjectId || projectAccess.canCreateTasks);

  /* timer */
  const { timer, elapsed, stopTimer } = useActiveTimer();

  useEffect(() => {
    if (!kindMenuOpen) return;
    const handleOutsideClick = (e: MouseEvent) => {
      if (createRef.current && !createRef.current.contains(e.target as Node)) {
        setKindMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [kindMenuOpen]);

  useEffect(() => {
    if (!kindMenuOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setKindMenuOpen(false);
      createRef.current?.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]')?.focus();
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [kindMenuOpen]);

  /* Ctrl/Cmd+K → search */
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  /* toast auto-hide */
  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(''), 3500);
    return () => window.clearTimeout(id);
  }, [toast]);

  /* close mobile menu on route change */
  useEffect(() => { setMenuOpen(false); }, [location.pathname]);

  /* close mobile menu on Escape */
  useEffect(() => {
    if (!menuOpen) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        hamburgerRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [menuOpen]);

  /* focus first link when mobile menu opens */
  useEffect(() => {
    if (menuOpen) {
      requestAnimationFrame(() => firstMenuLinkRef.current?.focus());
    }
  }, [menuOpen]);

  /* close account dropdown on Escape / outside click */
  useEffect(() => {
    if (!accountOpen) return;
    const handler = (e: KeyboardEvent | MouseEvent) => {
      if (e instanceof KeyboardEvent && e.key === 'Escape') {
        setAccountOpen(false);
        avatarRef.current?.focus();
        return;
      }
      if (e instanceof MouseEvent && accountRef.current && !accountRef.current.contains(e.target as Node)) {
        setAccountOpen(false);
      }
    };
    window.addEventListener('keydown', handler);
    window.addEventListener('mousedown', handler);
    return () => {
      window.removeEventListener('keydown', handler);
      window.removeEventListener('mousedown', handler);
    };
  }, [accountOpen]);

  /* close mobile overlay on outside click (on backdrop, not menu) */
  const handleOverlayClick = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
      setMenuOpen(false);
    }
  }, []);

  // O menu fica aberto até o servidor responder, para o "Sair" mostrar o loading padrão (HU-0001).
  const logout = async () => { try { await api.logout(); } finally { setAccountOpen(false); } };

  return (
    <>
      <TopBar $organizations={organizations.length > 1} $timer={Boolean(timer)}>
        {/* mobile hamburger */}
        <HamburgerButton
          ref={hamburgerRef}
          aria-label={menuOpen ? 'Fechar menu' : 'Abrir menu'}
          aria-expanded={menuOpen}
          aria-haspopup="menu"
          onClick={() => setMenuOpen((v) => !v)}
        >
          {menuOpen ? <X size={18} /> : <Menu size={18} />}
        </HamburgerButton>

        {/* brand */}
        <BrandLink to={canUseWorkspace ? '/home' : '/requests'} aria-label="Prisma WorkSpace — página inicial">
          <BrandMark size={28} />
          <span className="label">Prisma<em> WorkSpace</em></span>
        </BrandLink>

        {/* desktop nav global (D88) */}
        <Nav aria-label="Navegação principal">
          {navItems.map(({ to, label, icon: Icone, end }) => (
            <NavItem key={to} to={to} end={end} aria-label={label} title={label}>
              <Icone size={14} />
              <span className="nav-label">{label}</span>
            </NavItem>
          ))}
        </Nav>

        <Spacer />

        {/* search */}
        <SearchButton onClick={() => setSearchOpen(true)} aria-label="Abrir pesquisa global (Ctrl K)">
          <Search size={14} /><span>Buscar...</span><kbd>Ctrl K</kbd>
        </SearchButton>

        {/* org picker */}
        {/* Com uma única organização o seletor não oferece escolha alguma: só ocupa
            espaço na barra. Aparece a partir da segunda. */}
        {organizations.length > 1 && (
          <OrganizationPicker title="Organização ativa">
            <Building2 size={14} />
            <select
              value={current.id}
              aria-label="Selecionar organização"
              onChange={(e) => {
                switchOrganization(e.target.value);
                navigate(current.role === 8 ? '/requests' : '/home');
              }}
            >
              {organizations.map((org) => (
                <option key={org.id} value={org.id}>{org.name}</option>
              ))}
            </select>
          </OrganizationPicker>
        )}

        {/* active timer */}
        {timer && (
          <ActiveTimer
            as={ActionButton}
            loading={stopTimer.isPending}
            loadingLabel="Parando apontamento"
            onClick={() => stopTimer.mutate(timer.workItemId)}
            title="Parar apontamento"
          >
            <Clock size={13} />
            <span>{timer.workItemTitle ?? 'Tarefa'}</span>
            {formatClock(elapsed)}
            <Square size={11} />
          </ActiveTimer>
        )}

        {/* novo item */}
        {canCreateItem && <CreateWrap ref={createRef}>
          <Primary
            aria-label="Novo item"
            aria-expanded={kindMenuOpen}
            aria-haspopup="menu"
            onClick={() => setKindMenuOpen((v) => !v)}
          >
            <Plus size={14} /><span>Novo item</span>
          </Primary>
          {kindMenuOpen && (
            <CreateKindDropdown role="menu" aria-label="Selecione o tipo de item">
              {DEFAULT_CREATE_KINDS.map((k) => {
                const meta = kindMeta(k);
                const IconComp = KIND_ICONS[k] ?? Plus;
                const color = KIND_COLORS[k] ?? meta.color;
                return (
                  <KindDropItem
                    key={k}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setCreateKind(k);
                      setKindMenuOpen(false);
                      setCreateOpen(true);
                    }}
                  >
                    <span style={{ background: `${color}18`, color }}>
                      <IconComp size={15} color={color} />
                    </span>
                    <strong>{meta.label}</strong>
                  </KindDropItem>
                );
              })}
            </CreateKindDropdown>
          )}
        </CreateWrap>}

        {/* notifications */}
        <NotificationCenter />

        {/* Ajuda da página atual (HU-0003, CA-3) */}
        <PageHelpButton />

        <ThemeButton
          type="button"
          aria-label={mode === 'light' ? 'Ativar modo escuro' : 'Ativar modo claro'}
          title={mode === 'light' ? 'Modo escuro' : 'Modo claro'}
          onClick={toggleMode}
        >
          {mode === 'light' ? <Moon size={15} /> : <Sun size={15} />}
        </ThemeButton>

        {/* account menu */}
        <AccountWrap ref={accountRef}>
          <Avatar
            ref={avatarRef}
            aria-label="Menu da conta"
            aria-expanded={accountOpen}
            aria-haspopup="menu"
            onClick={() => setAccountOpen((v) => !v)}
          >
            EU<ChevronDown size={10} />
          </Avatar>
          {accountOpen && (
            <AccountDropdown role="menu">
              {canUseWorkspace && (
                <DropItem
                  role="menuitem"
                  onClick={() => { setAccountOpen(false); setMyTimeOpen(true); }}
                >
                  <Clock size={14} />Meu Tempo
                </DropItem>
              )}
              {canConfigure && (
                <DropItem
                  role="menuitem"
                  onClick={() => { setAccountOpen(false); navigate('/settings'); }}
                >
                  <Settings size={14} />Configurações
                </DropItem>
              )}
              {organizationCreation.data?.canCreate && (
                <DropItem
                  role="menuitem"
                  onClick={() => { setAccountOpen(false); setNewOrganizationOpen(true); }}
                >
                  <Building2 size={14} />Nova organização
                </DropItem>
              )}
              <DropItem
                role="menuitem"
                onClick={() => { setAccountOpen(false); navigate('/ajuda'); }}
              >
                <CircleHelp size={14} />Central de ajuda
              </DropItem>
              <DropDivider />
              <DropItem as={ActionButton} role="menuitem" loadingLabel="Saindo" onClick={logout}>
                <LogOut size={14} />Sair
              </DropItem>
            </AccountDropdown>
          )}
        </AccountWrap>
      </TopBar>

      <MyTimeDialog
        open={myTimeOpen}
        onClose={() => setMyTimeOpen(false)}
        onChanged={() => queryClient.invalidateQueries({ queryKey: ['my-weekly-time'] })}
      />

      {newOrganizationOpen && (
        <NewOrganizationDialog
          onClose={() => setNewOrganizationOpen(false)}
          restoreFocus={() => accountRef.current?.querySelector<HTMLButtonElement>('button')?.focus()}
          onCreated={(organization) => {
            setNewOrganizationOpen(false);
            queryClient.setQueryData<OrganizationSummary[]>(['organizations'],
              (list) => [...(list ?? []), organization]);
            switchOrganization(organization.id);
            navigate('/home');
          }}
        />
      )}

      {/* mobile menu overlay */}
      {menuOpen && (
        <MobileOverlay role="dialog" aria-modal="true" aria-label="Menu de navegação" onClick={handleOverlayClick}>
          <MobileMenu ref={menuRef} role="menu">
            {navItems.map(({ to, label, icon: Icone, end }, indice) => (
              <MobileNavItem
                key={to}
                to={to}
                end={end}
                role="menuitem"
                /* O primeiro item visível recebe o foco ao abrir o menu, qualquer que seja
                   ele: para o solicitante externo a lista começa em "Solicitações". */
                ref={indice === 0 ? firstMenuLinkRef : undefined}
              >
                <Icone size={17} />{label}
              </MobileNavItem>
            ))}
            {canConfigure && (
              <MobileNavItem to="/settings" role="menuitem">
                <Settings size={17} />Configurações
              </MobileNavItem>
            )}
            <MobileNavItem to="/ajuda" role="menuitem">
              <CircleHelp size={17} />Central de ajuda
            </MobileNavItem>
          </MobileMenu>
        </MobileOverlay>
      )}

      {/* dialogs */}
      <GlobalSearchDialog
        open={searchOpen}
        currentProjectId={currentProjectId}
        onOpenChange={setSearchOpen}
        onCreateTask={canCreateItem ? () => setCreateOpen(true) : undefined}
        canCreateProject={organizationAccess.canCreate}
      />
      <QuickCreateDialog
        open={createOpen}
        currentProjectId={currentProjectId}
        initialKind={createKind}
        onOpenChange={setCreateOpen}
        onCreated={setToast}
      />
      {toast && <Toast role="status">{toast}</Toast>}
    </>
  );
}
