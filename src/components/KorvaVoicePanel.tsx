import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Button, List, Popconfirm, Progress, Slider, Space, Tag, Typography, message } from 'antd';
import {
  CheckOutlined,
  DeleteOutlined,
  DownloadOutlined,
  LoadingOutlined,
  PlayCircleOutlined,
  StopOutlined,
} from '@ant-design/icons';
import { KORVA_STEPS_LIMITS, useSettingsStore } from '../store/useSettingsStore';
import { korvaVoiceLabel } from '../utils/korvaVoice';
import {
  KORVA_TOTAL_BYTES,
  KORVA_VOICES,
  korvaEngine,
  type KorvaDownloadProgress,
  type KorvaStatus,
} from '../services/local/korvaEngine';

const { Text } = Typography;

const SAMPLE_TEXT = 'Xin chào! Đây là giọng đọc chạy ngay trên máy của bạn, không cần máy chủ và không cần mạng.';
// A silent clip played inside the tap to unlock the preview <audio> on iOS (the real sound arrives seconds later)
const SILENT_WAV =
  'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=';

const mb = (bytes: number) => (bytes / 1048576).toFixed(bytes >= 10 * 1048576 ? 0 : 1);

interface Props {
  /** Called after the user picks a voice, e.g. to close the drawer. */
  onSelected?: () => void;
}

/** Tab "Offline (Korva)": download the model, choose a voice, trade speed against quality. */
export const KorvaVoicePanel: React.FC<Props> = ({ onSelected }) => {
  const { selectedVoiceURI, setSelectedVoiceURI, setTtsEngine, setEngineMode, korvaSteps, setKorvaSteps } =
    useSettingsStore();

  const [status, setStatus] = useState<KorvaStatus | null>(null);
  const [downloadedBytes, setDownloadedBytes] = useState(0);
  const [progress, setProgress] = useState<KorvaDownloadProgress | null>(null);
  const [downloading, setDownloading] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const [draftSteps, setDraftSteps] = useState<number | null>(null);
  const [previewing, setPreviewing] = useState<string | null>(null);
  const [lastPreview, setLastPreview] = useState<{ voice: string; seconds: number; ms: number } | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const previewUrlRef = useRef<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const s = await korvaEngine.getStatus();
      setStatus(s.status);
      setDownloadedBytes(s.downloadedBytes);
    } catch {
      setStatus('unsupported');
    }
  }, []);

  useEffect(() => {
    let alive = true;
    korvaEngine
      .getStatus()
      .then((s) => {
        if (!alive) return;
        setStatus(s.status);
        setDownloadedBytes(s.downloadedBytes);
      })
      .catch(() => alive && setStatus('unsupported'));
    return () => {
      alive = false;
      abortRef.current?.abort();
      audioRef.current?.pause();
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    };
  }, []);

  const startDownload = async () => {
    const controller = new AbortController();
    abortRef.current = controller;
    setDownloading(true);
    setProgress(null);
    try {
      await korvaEngine.download(setProgress, controller.signal);
      message.success('Đã tải xong giọng Korva. Bạn có thể dùng offline.');
    } catch (error) {
      if ((error as { name?: string })?.name === 'AbortError') {
        message.info('Đã dừng tải. Lần sau sẽ tiếp tục từ chỗ đã tải.');
      } else {
        message.error(`Không tải được giọng Korva: ${error instanceof Error ? error.message : String(error)}`);
      }
    } finally {
      setDownloading(false);
      abortRef.current = null;
      await refresh();
    }
  };

  const removeModel = async () => {
    await korvaEngine.remove();
    setProgress(null);
    message.success('Đã xóa giọng Korva khỏi máy.');
    await refresh();
  };

  const choose = (id: string) => {
    if (status !== 'ready') {
      message.warning('Hãy tải giọng Korva về máy trước.');
      return;
    }
    setSelectedVoiceURI(`korva:${id}`);
    setTtsEngine('korva');
    setEngineMode('korva');
    message.success(`Đã chọn: ${korvaVoiceLabel(id)} (Korva offline)`);
    onSelected?.();
  };

  const preview = async (id: string) => {
    if (status !== 'ready' || previewing) return;
    setPreviewing(id);
    try {
      // Create + unlock the <audio> while still inside the tap, then fill it once the sound is ready
      const audio = audioRef.current ?? new Audio();
      audioRef.current = audio;
      audio.src = SILENT_WAV;
      await audio.play().catch(() => undefined);
      const { blob, seconds, ms } = await korvaEngine.synthesizeWav({ text: SAMPLE_TEXT, voice: id, steps: korvaSteps });
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
      const url = URL.createObjectURL(blob);
      previewUrlRef.current = url;
      audio.src = url;
      setLastPreview({ voice: id, seconds, ms });
      await audio.play();
    } catch (error) {
      message.error(`Không nghe thử được: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setPreviewing(null);
    }
  };

  const shownSteps = draftSteps ?? korvaSteps;
  const percent = progress ? Math.min(100, Math.floor((progress.receivedBytes / progress.totalBytes) * 100)) : 0;
  const totalMb = mb(KORVA_TOTAL_BYTES);
  const slow = lastPreview ? lastPreview.seconds / (lastPreview.ms / 1000) < 1 : false;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <Alert
        type="info"
        showIcon
        message="Chạy ngay trên máy, không cần server"
        description={`Giọng KorvaTTS (huấn luyện riêng cho tiếng Việt). Cần tải khoảng ${totalMb} MB một lần (nên dùng Wi-Fi), sau đó dùng được khi không có mạng. Trên điện thoại có thể chậm hơn thời gian thực: giảm số bước bên dưới để nhanh hơn.`}
        style={{ borderRadius: 8, fontSize: 12 }}
      />

      {status === 'unsupported' && (
        <Alert type="warning" showIcon message="Thiết bị này chưa hỗ trợ giọng offline" style={{ borderRadius: 8 }} />
      )}

      {status !== null && status !== 'unsupported' && (
        <div style={{ padding: '10px 12px', background: 'var(--surface-alt)', borderRadius: 8 }}>
          {downloading ? (
            <>
              <Progress percent={percent} size="small" status="active" />
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <Text type="secondary" style={{ fontSize: 12 }}>
                  {progress ? `${mb(progress.receivedBytes)} / ${mb(progress.totalBytes)} MB` : 'Đang bắt đầu…'}
                </Text>
                <Button size="small" icon={<StopOutlined />} onClick={() => abortRef.current?.abort()}>
                  Hủy
                </Button>
              </div>
            </>
          ) : status === 'ready' ? (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <Space size={6}>
                <Tag color="success" style={{ margin: 0 }}>Đã sẵn sàng</Tag>
                <Text type="secondary" style={{ fontSize: 12 }}>{mb(downloadedBytes)} MB trên máy</Text>
              </Space>
              <Popconfirm
                title="Xóa giọng Korva khỏi máy?"
                description="Bạn sẽ phải tải lại nếu muốn dùng."
                okText="Xóa"
                cancelText="Giữ lại"
                onConfirm={removeModel}
              >
                <Button size="small" danger icon={<DeleteOutlined />}>Xóa</Button>
              </Popconfirm>
            </div>
          ) : (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <Text type="secondary" style={{ fontSize: 12 }}>
                {status === 'partial' ? `Đã tải ${mb(downloadedBytes)} / ${totalMb} MB` : `Chưa tải (${totalMb} MB)`}
              </Text>
              <Button size="small" type="primary" icon={<DownloadOutlined />} onClick={startDownload}>
                {status === 'partial' ? 'Tiếp tục tải' : 'Tải về'}
              </Button>
            </div>
          )}
        </div>
      )}

      <div>
        <Text strong style={{ fontSize: 13 }}>
          Tốc độ ↔ Chất lượng: {shownSteps} bước
        </Text>
        <div style={{ padding: '0 26px' }}>
        <Slider
          min={KORVA_STEPS_LIMITS.min}
          max={KORVA_STEPS_LIMITS.max}
          step={1}
          value={shownSteps}
          onChange={setDraftSteps}
          onChangeComplete={(v) => {
            setKorvaSteps(v);
            setDraftSteps(null);
          }}
          marks={{ [KORVA_STEPS_LIMITS.min]: 'Nhanh', [KORVA_STEPS_LIMITS.def]: 'Mặc định', [KORVA_STEPS_LIMITS.max]: 'Hay nhất' }}
          ariaLabelForHandle="Số bước tạo giọng"
        />
        </div>
        <Text type="secondary" style={{ fontSize: 11 }}>
          Ít bước hơn = tạo giọng nhanh hơn nhưng giọng kém tự nhiên hơn. Muốn nghe ở tốc độ 2.0 thì cần chọn ít bước.
        </Text>
      </div>

      {lastPreview && (
        <Alert
          type={slow ? 'warning' : 'success'}
          showIcon
          style={{ borderRadius: 8, fontSize: 12 }}
          message={`${korvaVoiceLabel(lastPreview.voice)}: tạo ${lastPreview.seconds.toFixed(1)} giây âm thanh trong ${(lastPreview.ms / 1000).toFixed(1)} giây (${(lastPreview.seconds / (lastPreview.ms / 1000)).toFixed(1)}x thời gian thực)`}
          description={slow ? 'Chậm hơn thời gian thực: nghe sẽ bị ngắt quãng. Hãy giảm số bước.' : undefined}
        />
      )}

      <List
        size="small"
        dataSource={KORVA_VOICES}
        renderItem={(id) => {
          const selected = selectedVoiceURI === `korva:${id}`;
          return (
            <List.Item
              style={{ padding: '8px 4px' }}
              actions={[
                <Button
                  key="play"
                  size="small"
                  type="text"
                  disabled={status !== 'ready' || (!!previewing && previewing !== id)}
                  icon={previewing === id ? <LoadingOutlined /> : <PlayCircleOutlined />}
                  onClick={() => preview(id)}
                  aria-label={`Nghe thử ${korvaVoiceLabel(id)}`}
                />,
                <Button
                  key="pick"
                  size="small"
                  type={selected ? 'primary' : 'default'}
                  icon={selected ? <CheckOutlined /> : undefined}
                  disabled={status !== 'ready'}
                  onClick={() => choose(id)}
                >
                  {selected ? 'Đang dùng' : 'Chọn'}
                </Button>,
              ]}
            >
              <Text style={{ fontSize: 14 }}>{korvaVoiceLabel(id)}</Text>
            </List.Item>
          );
        }}
      />
    </div>
  );
};
