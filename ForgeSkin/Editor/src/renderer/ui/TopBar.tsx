import { ActionIcon, Button, Group, Menu, Popover, SegmentedControl, Stack, Switch, Text, Tooltip } from '@mantine/core';
import {
  IconArrowBackUp,
  IconArrowForwardUp,
  IconBox,
  IconGridDots,
  IconChevronDown,
  IconDownload,
  IconFileImport,
  IconFileZip,
  IconFolder,
  IconListCheck,
  IconPackage,
  IconPackageExport,
  IconRefresh,
  IconRestore,
  IconSettings,
  IconWorldUpload,
} from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { TITLEBAR_READY, TITLEBAR_SLOT } from '../../../../../Desktop/shell/titlebar-ids';
import { exportObj, exportPack, exportThunderstore, exportUvTemplates, moveDataFolder } from '../actions';
import { useStore } from '../store';
import { t, useLang, type Lang } from '../i18n';
import { Info } from './Features';
import { exportGameFiles, ReplaceModal, RestoreModal } from './GameFiles';
import { useCharacter } from '../character/state';
import { CharacterExportModal } from '../character/CharacterPanels';
import { HelpButton } from './HelpDocs';
import { ApplyCurrent } from './Library';

/** A settings section: its title (with what it is for) over its controls. */
function Section({ title, info, children }: { title: string; info?: string; children: React.ReactNode }) {
  return (
    <Stack gap={6}>
      <Group gap={4} wrap="nowrap">
        <Text size="xs" c="dimmed">
          {title}
        </Text>
        {info && <Info label={info} />}
      </Group>
      {children}
    </Stack>
  );
}

/** A folder path on one line, cut in the middle when long (the drive and the last folder stay); the whole path on hover. */
function PathText({ path }: { path: string }) {
  const cut = Math.max(path.lastIndexOf('\\'), path.lastIndexOf('/'));
  return (
    <Tooltip label={path} multiline w={300} style={{ wordBreak: 'break-all' }}>
      <Text size="xs" style={{ display: 'flex', minWidth: 0, userSelect: 'text' }}>
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{path.slice(0, cut)}</span>
        <span style={{ flexShrink: 0, whiteSpace: 'nowrap' }}>{path.slice(cut)}</span>
      </Text>
    </Tooltip>
  );
}

/** Settings for the whole editor: language, 自动应用, the game folder, the data folder, updates (a profile's own plugin is in its menu). */
function SettingsMenu() {
  const lang = useLang();
  const dataDir = useStore((s) => s.dataDir);
  const game = useStore((s) => s.game);
  const autoApply = useStore((s) => s.prefs.autoApply);
  const { setPrefs, refreshGame, refreshProfiles, chooseGameDir, checkUpdate, startUpdate } = useStore.getState();
  const [version, setVersion] = useState('');
  const [checking, setChecking] = useState(false);
  const [edition, setEdition] = useState<'dev' | 'installed' | 'portable'>('installed');
  useEffect(() => void window.forge.version().then(setVersion), []);
  useEffect(() => void window.forge.edition().then(setEdition), []);
  const updateVersion = useStore((s) => (s.update || s.updateReady ? null : s.updateVersion));
  const check = () => {
    setChecking(true);
    void checkUpdate(true).finally(() => setChecking(false));
  };
  const gameState = !game ? t('topBar.k6') : !game.found ? t('topBar.k7') : game.running ? t('topBar.k8') : t('topBar.k9');
  return (
    <>
      <Popover position="bottom-end" width={320} shadow="md">
        <Popover.Target>
          <Tooltip label={t('topBar.settings')}>
            <ActionIcon size={30} variant="subtle" color="gray" aria-label={t('topBar.settings')} data-tour="settings">
              <IconSettings size={19} />
            </ActionIcon>
          </Tooltip>
        </Popover.Target>
        <Popover.Dropdown>
          <Stack gap="md">
            <Section title={t('topBar.language')}>
              <SegmentedControl
                fullWidth
                size="xs"
                value={lang}
                onChange={(v) => setPrefs({ lang: v as Lang })}
                data={[
                  { value: 'zh', label: t('lang.zh') },
                  { value: 'en', label: t('lang.en') },
                ]}
              />
            </Section>
            <Group gap={6} wrap="nowrap">
              <Switch size="sm" label={t('topBar.autoApply')} checked={autoApply} onChange={(e) => setPrefs({ autoApply: e.currentTarget.checked })} style={{ flex: 1 }} />
              <Info label={t('topBar.autoApplyInfo')} />
            </Group>
            <Section title={t('settings.game')} info={gameState}>
              <Text size="xs" style={{ userSelect: 'text', wordBreak: 'break-all' }}>
                {game?.gameDir ?? t('topBar.k7')}
              </Text>
              <Group gap={6} grow>
                <Button variant="default" size="xs" leftSection={<IconRefresh size={14} />} onClick={() => void Promise.all([refreshGame(), refreshProfiles()])}>
                  {t('topBar.k10')}
                </Button>
                <Button variant="default" size="xs" leftSection={<IconFolder size={14} />} onClick={() => void chooseGameDir()}>
                  {t('topBar.k11')}
                </Button>
              </Group>
            </Section>
            <Section title={t('dataDir.title')} info={t(`dataDir.info.${edition}`)}>
              <PathText path={dataDir} />
              <Group gap={6} grow>
                <Tooltip label={t('dataDir.dev')} disabled={edition !== 'dev'} multiline w={240}>
                  <span style={{ display: 'flex' }}>
                    <Button variant="default" size="xs" fullWidth disabled={edition === 'dev'} onClick={() => void moveDataFolder()}>
                      {t('dataDir.change')}
                    </Button>
                  </span>
                </Tooltip>
                <Button variant="default" size="xs" leftSection={<IconFolder size={14} />} onClick={() => void window.forge.openPath(dataDir)}>
                  {t('dataDir.open')}
                </Button>
              </Group>
            </Section>
            <Button variant="default" size="xs" leftSection={<IconRefresh size={14} />} loading={checking} onClick={check}>
              {t('topBar.checkUpdate', { v0: version })}
            </Button>
            {updateVersion && (
              <Button size="xs" color="flare" leftSection={<IconDownload size={14} />} onClick={startUpdate}>
                {t('topBar.update.getVersion', { v0: updateVersion })}
              </Button>
            )}
          </Stack>
        </Popover.Dropdown>
      </Popover>
    </>
  );
}

/** Getting the work to other players, by category: a weapon skin as a mod, a pack, game files or models; a character as a mod. */
function ExportMenu() {
  const [replace, setReplace] = useState(false);
  const [restore, setRestore] = useState(false);
  const [charExport, setCharExport] = useState(false);
  const character = useCharacter((c) => c.mode === 'character');
  return (
    <>
      <Menu position="bottom-end" width={300}>
        <Menu.Target>
          <Button size="sm" variant="light" color="cyan" leftSection={<IconDownload size={15} />} rightSection={<IconChevronDown size={14} />} data-tour="export">
            {t('topBar.export')}
          </Button>
        </Menu.Target>
        {character ? (
          <Menu.Dropdown>
            <Menu.Item leftSection={<IconWorldUpload size={14} />} onClick={() => setCharExport(true)}>
              {t('actions.exportMod')}
            </Menu.Item>
          </Menu.Dropdown>
        ) : (
          <Menu.Dropdown>
            <Menu.Item leftSection={<IconListCheck size={14} />} onClick={() => useStore.setState({ checkOpen: true })}>
              {t('check.open')}
            </Menu.Item>
            <Menu.Divider />
            <Menu.Item leftSection={<IconWorldUpload size={14} />} onClick={() => void exportThunderstore()}>
              {t('actions.exportMod')}
            </Menu.Item>
            <Menu.Item leftSection={<IconPackageExport size={14} />} onClick={() => void exportPack()}>
              {t('topBar.k49')}
            </Menu.Item>
            <Menu.Divider />
            <Menu.Label>
              <Group gap={6} wrap="nowrap">
                {t('gameFiles.group')}
                <Info label={t('gameFiles.groupInfo')} />
              </Group>
            </Menu.Label>
            <Menu.Item leftSection={<IconFileImport size={14} />} onClick={() => setReplace(true)}>
              {t('gameFiles.replace')}
            </Menu.Item>
            <Menu.Item leftSection={<IconRestore size={14} />} onClick={() => setRestore(true)}>
              {t('gameFiles.restore')}
            </Menu.Item>
            <Menu.Item leftSection={<IconFileZip size={14} />} onClick={() => void exportGameFiles()}>
              {t('gameFiles.export')}
            </Menu.Item>
            <Menu.Divider />
            <Menu.Item leftSection={<IconBox size={14} />} onClick={() => void exportObj('separate')}>
              {t('topBar.k50')}
            </Menu.Item>
            <Menu.Item leftSection={<IconPackage size={14} />} onClick={() => void exportObj('merged')}>
              {t('topBar.k51')}
            </Menu.Item>
            <Menu.Item leftSection={<IconGridDots size={14} />} onClick={() => void exportUvTemplates()}>
              {t('topBar.uvTemplate')}
            </Menu.Item>
          </Menu.Dropdown>
        )}
      </Menu>
      <ReplaceModal opened={replace} onClose={() => setReplace(false)} />
      <RestoreModal opened={restore} onClose={() => setRestore(false)} />
      <CharacterExportModal opened={charExport} onClose={() => setCharExport(false)} />
    </>
  );
}

/** Undo and redo, always on the bar. */
function UndoRedo() {
  const undo = useStore((s) => s.undo.length);
  const redo = useStore((s) => s.redo.length);
  const { undoEdit, redoEdit } = useStore.getState();
  return (
    <>
      <Tooltip label={t('app.undo')}>
        <ActionIcon variant="subtle" color="gray" disabled={!undo} onClick={undoEdit} aria-label={t('app.undo')}>
          <IconArrowBackUp size={17} />
        </ActionIcon>
      </Tooltip>
      <Tooltip label={t('app.redo')}>
        <ActionIcon variant="subtle" color="gray" disabled={!redo} onClick={redoEdit} aria-label={t('app.redo')}>
          <IconArrowForwardUp size={17} />
        </ActionIcon>
      </Tooltip>
    </>
  );
}

/** The editor's controls on the shell's title bar (Desktop/shell, which draws the name and the window buttons): undo and redo right
 * after the name, where they stay whatever panels are open; 应用到档案, 导出, the tutorial and the settings in the bar's slot. */
export function TopBar() {
  const [slot, setSlot] = useState(() => document.getElementById(TITLEBAR_SLOT));
  const [history, setHistory] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (slot) return;
    const found = () => setSlot(document.getElementById(TITLEBAR_SLOT));
    window.addEventListener(TITLEBAR_READY, found, { once: true });
    found();
    return () => window.removeEventListener(TITLEBAR_READY, found);
  }, [slot]);
  useEffect(() => {
    const brand = slot?.parentElement?.querySelector('.ftb-brand');
    if (!brand) return;
    const host = document.createElement('div');
    host.className = 'topbar undo-redo';
    host.dataset.tour = 'undo-redo';
    brand.after(host);
    setHistory(host);
    return () => host.remove();
  }, [slot]);
  if (!slot) return null;
  return (
    <>
      {history && createPortal(<UndoRedo />, history)}
      {createPortal(
        <div className="topbar">
          <ApplyCurrent />
          <ExportMenu />
          <HelpButton />
          <SettingsMenu />
        </div>,
        slot,
      )}
    </>
  );
}
