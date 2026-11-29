import { ActionIcon, Alert, Avatar, Button, Card, Group, Loader, Select, SimpleGrid, Stack, Text, Title, Tooltip } from '@mantine/core';
import { IconMicrophone, IconMicrophoneOff, IconVideo, IconVideoOff } from '@tabler/icons-react';
import { Room, type LocalAudioTrack, type LocalVideoTrack } from 'livekit-client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { applyBackground, readChoice, saveChoice, type BackgroundChoice } from './background';
import { BackgroundPicker } from './BackgroundPicker';
import { openLocalMedia, type LocalMedia } from './useCall';
import { TrackVideo } from './VideoTile';
import classes from './meet.module.css';

const MIC_KEY = 'smarthub.meet.mic';
const CAM_KEY = 'smarthub.meet.cam';
const readFlag = (key: string) => {
  try {
    return localStorage.getItem(key) !== '0';
  } catch {
    return true;
  }
};
const saveFlag = (key: string, on: boolean) => {
  try {
    localStorage.setItem(key, on ? '1' : '0');
  } catch {
    // segue
  }
};

/**
 * Antes de entrar: vê a própria câmera, liga/desliga microfone e câmera, escolhe aparelhos e o fundo. Ao entrar, as
 * faixas passam para a chamada (não pede a câmera de novo).
 */
export function PreJoin({
  title,
  subtitle,
  name,
  joinLabel = 'Entrar',
  joining,
  error,
  extra,
  initialCam,
  onJoin,
}: {
  title: string;
  subtitle?: ReactNode;
  name: string;
  joinLabel?: string;
  joining?: boolean;
  error?: string | null;
  extra?: ReactNode;
  /** Começa com a câmera ligada (vídeo) ou desligada (voz); sem isso, a última escolha da pessoa. */
  initialCam?: boolean;
  onJoin: (media: LocalMedia) => void;
}) {
  const [audio, setAudio] = useState<LocalAudioTrack | null>(null);
  const [video, setVideo] = useState<LocalVideoTrack | null>(null);
  const [loading, setLoading] = useState(true);
  const [problem, setProblem] = useState<string | null>(null);
  const [micOn, setMicOn] = useState(() => readFlag(MIC_KEY));
  const [camOn, setCamOn] = useState(() => initialCam ?? readFlag(CAM_KEY));
  const [background, setBackground] = useState<BackgroundChoice>({ kind: 'none' });
  const [bgBusy, setBgBusy] = useState(false);
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]);
  const [cams, setCams] = useState<MediaDeviceInfo[]>([]);
  const handed = useRef(false);
  const tracks = useRef<{ audio: LocalAudioTrack | null; video: LocalVideoTrack | null }>({ audio: null, video: null });

  useEffect(() => {
    let cancelled = false;
    void openLocalMedia().then(async (media) => {
      if (cancelled) {
        media.audio?.stop();
        media.video?.stop();
        return;
      }
      tracks.current = media;
      setAudio(media.audio);
      setVideo(media.video);
      setProblem(media.problem);
      setLoading(false);
      const [a, v] = await Promise.all([Room.getLocalDevices('audioinput', false), Room.getLocalDevices('videoinput', false)]);
      if (cancelled) return;
      setMics(a.filter((d) => d.deviceId));
      setCams(v.filter((d) => d.deviceId));
      const saved = readChoice();
      if (media.video && saved.kind !== 'none') {
        setBgBusy(true);
        try {
          await applyBackground(media.video, saved);
          if (!cancelled) setBackground(saved);
        } catch (err) {
          console.error('[reunioes] fundo', err);
        } finally {
          if (!cancelled) setBgBusy(false);
        }
      }
    });
    return () => {
      cancelled = true;
      // Saiu sem entrar: solta câmera e microfone.
      if (!handed.current) {
        tracks.current.audio?.stop();
        tracks.current.video?.stop();
      }
    };
  }, []);

  async function chooseBackground(choice: BackgroundChoice) {
    if (!video) return;
    setBgBusy(true);
    try {
      await applyBackground(video, choice);
      setBackground(choice);
      saveChoice(choice);
    } catch (err) {
      console.error('[reunioes] fundo', err);
      setProblem('Não deu para aplicar o fundo neste aparelho.');
    } finally {
      setBgBusy(false);
    }
  }

  const toggleMic = () => {
    setMicOn((on) => {
      saveFlag(MIC_KEY, !on);
      return !on;
    });
  };
  const toggleCam = () => {
    setCamOn((on) => {
      saveFlag(CAM_KEY, !on);
      return !on;
    });
  };

  const join = () => {
    handed.current = true;
    onJoin({ audio, video, micOn: micOn && !!audio, camOn: camOn && !!video, background });
  };

  return (
    <SimpleGrid cols={{ base: 1, md: 2 }} spacing="lg">
      <Stack gap="sm">
        <div className={classes.preview}>
          {video && camOn ? (
            <TrackVideo track={video} mirror />
          ) : (
            <div className={classes.avatarWrap}>
              {loading ? (
                <Loader color="gray" />
              ) : (
                <Avatar size={72} radius="xl" color="brand" variant="filled">
                  {name.slice(0, 1).toUpperCase()}
                </Avatar>
              )}
            </div>
          )}
          <Group gap="xs" style={{ position: 'absolute', bottom: 8, left: 0, right: 0 }} justify="center">
            <Tooltip label={micOn ? 'Desligar microfone' : 'Ligar microfone'}>
              <ActionIcon size={48} radius="xl" variant={micOn ? 'white' : 'filled'} color={micOn ? 'dark' : 'red'} onClick={toggleMic} disabled={!audio} aria-label={micOn ? 'Desligar microfone' : 'Ligar microfone'}>
                {micOn && audio ? <IconMicrophone size={22} /> : <IconMicrophoneOff size={22} />}
              </ActionIcon>
            </Tooltip>
            <Tooltip label={camOn ? 'Desligar câmera' : 'Ligar câmera'}>
              <ActionIcon size={48} radius="xl" variant={camOn ? 'white' : 'filled'} color={camOn ? 'dark' : 'red'} onClick={toggleCam} disabled={!video} aria-label={camOn ? 'Desligar câmera' : 'Ligar câmera'}>
                {camOn && video ? <IconVideo size={22} /> : <IconVideoOff size={22} />}
              </ActionIcon>
            </Tooltip>
          </Group>
        </div>
        {problem && (
          <Alert variant="light" color="yellow">
            {problem}
          </Alert>
        )}
        <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="sm">
          {mics.length > 1 && audio && (
            <Select
              label="Microfone"
              data={mics.map((d, i) => ({ value: d.deviceId, label: d.label || `Microfone ${i + 1}` }))}
              defaultValue={audio.mediaStreamTrack.getSettings().deviceId ?? null}
              allowDeselect={false}
              onChange={(id) => id && void audio.setDeviceId(id)}
              comboboxProps={{ withinPortal: true }}
            />
          )}
          {cams.length > 1 && video && (
            <Select
              label="Câmera"
              data={cams.map((d, i) => ({ value: d.deviceId, label: d.label || `Câmera ${i + 1}` }))}
              defaultValue={video.mediaStreamTrack.getSettings().deviceId ?? null}
              allowDeselect={false}
              onChange={(id) => id && void video.setDeviceId(id)}
              comboboxProps={{ withinPortal: true }}
            />
          )}
        </SimpleGrid>
      </Stack>
      <Card withBorder radius="sm" padding="md">
        <Stack gap="md">
          <div>
            <Title order={2} size="h3">
              {title}
            </Title>
            {subtitle && (
              <Text size="sm" c="dimmed">
                {subtitle}
              </Text>
            )}
          </div>
          {extra}
          {error && (
            <Alert variant="light" color="red">
              {error}
            </Alert>
          )}
          <Button size="md" onClick={join} loading={joining} disabled={loading}>
            {joinLabel}
          </Button>
          {video && (
            <div>
              <Text fw={600} size="sm" mb={6}>
                Fundo
              </Text>
              <BackgroundPicker value={background} onChange={chooseBackground} busy={bgBusy} />
            </div>
          )}
        </Stack>
      </Card>
    </SimpleGrid>
  );
}
