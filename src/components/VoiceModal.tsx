import React, { useState, useMemo, useCallback } from 'react';
import { SERVER_TABS, useServerAvailable } from '../utils/serverStatus';
import {
  Modal,
  Tabs,
  Button,
  Tag,
  Typography,
  Space,
  Input,
  Alert,
  Card,
  Progress,
  message,
} from 'antd';
import {
  PlayCircleOutlined,
  CheckOutlined,
  CustomerServiceOutlined,
  WomanOutlined,
  ManOutlined,
  AppleOutlined,
  WindowsOutlined,
  AndroidOutlined,
  SoundOutlined,
  StarFilled,
  GlobalOutlined,
  LoadingOutlined,
  ThunderboltFilled,
  CloudDownloadOutlined,
  CheckCircleFilled,
  FireFilled,
} from '@ant-design/icons';
import { useSettingsStore } from '../store/useSettingsStore';
import { formatVoiceInfo } from '../utils/voiceHelper';
import { EDGE_VOICES } from '../services/edgeTTSService';
import { KOKORO_VOICES } from '../services/kokoroClientService';
import { getVieNeuVoices } from '../services/vieneuService';
import { TTSServerSetting } from './TTSServerSetting';
import { VieNeuModeSwitch } from './VieNeuModeSwitch';

const { Text } = Typography;

interface VoiceModalProps {
  open: boolean;
  onClose: () => void;
  voices: SpeechSynthesisVoice[];
  vietnameseVoices: SpeechSynthesisVoice[];
  onPreviewVoice: (voiceURI: string, sampleText?: string) => void;
  isKokoroReady?: boolean;
  kokoroProgress?: number;
  isDownloadingKokoro?: boolean;
  onDownloadKokoroModel?: (onProgress?: (percent: number) => void) => Promise<void>;
}

/** The fields the three server-voice lists share. */
interface RowVoice {
  id: string;
  name: string;
  shortName: string;
  gender: string;
  badge: string;
  color: string;
  description: string;
  lang?: string;
  isRecommended?: boolean;
}

interface RowAccent {
  bg: string;
  border: string;
  button?: string;
  recommended: string;
}

const ACCENTS: Record<'edge' | 'kokoro' | 'vieneu', RowAccent> = {
  edge: { bg: 'var(--primary-soft)', border: 'var(--primary)', recommended: 'gold' },
  kokoro: { bg: 'var(--primary-soft)', border: 'var(--primary)', recommended: 'magenta' },
  vieneu: { bg: 'var(--primary-soft)', border: 'var(--primary)', recommended: 'cyan' },
};

const EMPTY_STYLE: React.CSSProperties = { textAlign: 'center', padding: 16, color: 'var(--muted)' };

interface VoiceRowProps {
  voice: RowVoice;
  accent: RowAccent;
  isSelected: boolean;
  isPreviewing: boolean;
  onPreview: (voice: RowVoice) => void;
  onSelect: (voice: RowVoice) => void;
}

// Memoised: typing in the search box, previewing or a re-render of App must not re-render every row.
const VoiceRow = React.memo<VoiceRowProps>(({ voice, accent, isSelected, isPreviewing, onPreview, onSelect }) => {
  const female = voice.gender === 'female';
  return (
    <div
      style={{
        padding: '12px 16px',
        borderRadius: 10,
        marginBottom: 8,
        background: isSelected ? accent.bg : 'var(--surface-alt)',
        border: isSelected ? `1.5px solid ${accent.border}` : '1px solid var(--border)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 12,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flex: 1, minWidth: 0 }}>
        <div
          style={{
            width: 42,
            height: 42,
            borderRadius: '50%',
            background: female ? 'rgba(224, 85, 159, 0.14)' : 'var(--primary-soft)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
            border: `1.5px solid ${female ? 'rgba(224, 85, 159, 0.45)' : 'var(--primary)'}`,
          }}
        >
          {female ? (
            <WomanOutlined style={{ color: '#e0559f', fontSize: 20 }} />
          ) : (
            <ManOutlined style={{ color: 'var(--primary)', fontSize: 20 }} />
          )}
        </div>

        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontWeight: 700, fontSize: 15, color: 'var(--text)' }}>{voice.name}</span>
            {voice.isRecommended && (
              <Tag color={accent.recommended} style={{ borderRadius: 8, fontWeight: 600 }}>
                Khuyên dùng
              </Tag>
            )}
            <Tag color={voice.color} style={{ borderRadius: 8, fontWeight: 500 }}>
              {voice.badge}
            </Tag>
          </div>
          <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 3, lineHeight: 1.4 }}>
            {voice.description}
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
        <Button
          icon={<PlayCircleOutlined />}
          onClick={() => onPreview(voice)}
          loading={isPreviewing}
          style={{ borderRadius: 6 }}
        >
          Nghe thử
        </Button>
        <Button
          type={isSelected ? 'primary' : 'default'}
          icon={isSelected ? <CheckOutlined /> : undefined}
          onClick={() => onSelect(voice)}
          style={{
            borderRadius: 6,
            fontWeight: 600,
            minWidth: 100,
            background: isSelected ? accent.button : undefined,
            borderColor: isSelected ? accent.button : undefined,
          }}
        >
          {isSelected ? 'Đang chọn' : 'Chọn giọng'}
        </Button>
      </div>
    </div>
  );
});

const renderPlatformIcon = (voiceName: string) => {
  const lower = voiceName.toLowerCase();
  if (lower.includes('apple') || lower.includes('ios') || lower.includes('linh') || lower.includes('an')) {
    return <AppleOutlined style={{ color: 'var(--text)', fontSize: 16 }} />;
  }
  if (lower.includes('microsoft') || lower.includes('windows') || lower.includes('natural')) {
    return <WindowsOutlined style={{ color: '#0078d4', fontSize: 16 }} />;
  }
  if (lower.includes('google') || lower.includes('android')) {
    return <AndroidOutlined style={{ color: '#34a853', fontSize: 16 }} />;
  }
  return <SoundOutlined style={{ color: 'var(--muted)', fontSize: 16 }} />;
};

interface SystemVoiceRowProps {
  voice: SpeechSynthesisVoice;
  compact?: boolean;
  isSelected: boolean;
  isPreviewing: boolean;
  onPreview: (voice: SpeechSynthesisVoice) => void;
  onSelect: (voice: SpeechSynthesisVoice) => void;
}

const SystemVoiceRow = React.memo<SystemVoiceRowProps>(
  ({ voice, compact = false, isSelected, isPreviewing, onPreview, onSelect }) => {
    const info = compact ? null : formatVoiceInfo(voice);
    return (
      <div
        style={{
          padding: compact ? '8px 12px' : '10px 14px',
          borderRadius: compact ? 6 : 8,
          marginBottom: compact ? 4 : 6,
          background: isSelected ? 'var(--primary-soft)' : 'var(--surface-alt)',
          border: compact ? undefined : isSelected ? '1.5px solid var(--primary)' : '1px solid var(--border)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1, minWidth: 0 }}>
          {renderPlatformIcon(voice.name)}
          {info ? (
            <div style={{ overflow: 'hidden' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={{ fontWeight: 600, fontSize: 14, color: 'var(--text)' }}>{info.displayName}</span>
                <Tag color={info.color} style={{ borderRadius: 6, fontSize: 11 }}>
                  {info.badge}
                </Tag>
              </div>
              <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2 }}>{voice.name}</div>
            </div>
          ) : (
            <>
              <span>{voice.name}</span>
              <Tag>{voice.lang}</Tag>
            </>
          )}
        </div>
        <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
          <Button
            size="small"
            icon={<PlayCircleOutlined />}
            onClick={() => onPreview(voice)}
            loading={isPreviewing}
            aria-label="Nghe thử"
          >
            {compact ? null : 'Nghe thử'}
          </Button>
          <Button
            type={isSelected ? 'primary' : 'default'}
            size="small"
            icon={isSelected && !compact ? <CheckOutlined /> : undefined}
            onClick={() => onSelect(voice)}
          >
            {isSelected ? 'Đang chọn' : 'Chọn'}
          </Button>
        </div>
      </div>
    );
  }
);

const VoiceModalImpl: React.FC<VoiceModalProps> = ({
  open,
  onClose,
  voices,
  vietnameseVoices,
  onPreviewVoice,
  isKokoroReady = false,
  kokoroProgress = 0,
  isDownloadingKokoro = false,
  onDownloadKokoroModel,
}) => {
  const serverAvailable = useServerAvailable();
  const {
    selectedVoiceURI,
    setSelectedVoiceURI,
    setTtsEngine,
    setEngineMode,
  } = useSettingsStore();

  const [activeTab, setActiveTab] = useState<string>('edge');
  const [previewingURI, setPreviewingURI] = useState<string | null>(null);

  // Search filter states
  const [edgeSearch, setEdgeSearch] = useState<string>('');
  const [kokoroSearch, setKokoroSearch] = useState<string>('');
  const [vieneuSearch, setVieNeuSearch] = useState<string>('');
  const [systemSearch, setSystemSearch] = useState<string>('');

  // Filter Edge Studio Voices
  const filteredEdgeVoices = useMemo(() => {
    if (!edgeSearch.trim()) return EDGE_VOICES;
    const q = edgeSearch.toLowerCase().trim();
    return EDGE_VOICES.filter(
      (v) =>
        v.name.toLowerCase().includes(q) ||
        v.region.toLowerCase().includes(q) ||
        v.badge.toLowerCase().includes(q) ||
        v.description.toLowerCase().includes(q)
    );
  }, [edgeSearch]);

  // Filter Kokoro Voices
  const filteredKokoroVoices = useMemo(() => {
    if (!kokoroSearch.trim()) return KOKORO_VOICES;
    const q = kokoroSearch.toLowerCase().trim();
    return KOKORO_VOICES.filter(
      (v) =>
        v.name.toLowerCase().includes(q) ||
        v.region.toLowerCase().includes(q) ||
        v.badge.toLowerCase().includes(q) ||
        v.description.toLowerCase().includes(q)
    );
  }, [kokoroSearch]);

  // Filter VieNeu Voices
  const vieneuMode = useSettingsStore((st) => st.vieneuMode);
  const filteredVieNeuVoices = useMemo(() => {
    const all = getVieNeuVoices(vieneuMode);
    if (!vieneuSearch.trim()) return all;
    const q = vieneuSearch.toLowerCase().trim();
    return all.filter(
      (v) =>
        v.name.toLowerCase().includes(q) ||
        v.region.toLowerCase().includes(q) ||
        v.badge.toLowerCase().includes(q) ||
        v.description.toLowerCase().includes(q)
    );
  }, [vieneuSearch, vieneuMode]);

  // Filter Web Speech voices
  const filteredSystemVNVoices = useMemo(() => {
    let list = vietnameseVoices;
    if (systemSearch.trim()) {
      const q = systemSearch.toLowerCase().trim();
      list = list.filter(
        (v) => v.name.toLowerCase().includes(q) || v.lang.toLowerCase().includes(q)
      );
    }
    return [...list].sort((a, b) => {
      const aIsStudio = /online|natural|neural|hoài|hoaimy|nam|namminh|linh|an/i.test(a.name) ? 1 : 0;
      const bIsStudio = /online|natural|neural|hoài|hoaimy|nam|namminh|linh|an/i.test(b.name) ? 1 : 0;
      return bIsStudio - aIsStudio;
    });
  }, [vietnameseVoices, systemSearch]);

  const otherVoices = useMemo(() => {
    const list = voices.filter((v) => !vietnameseVoices.includes(v));
    if (!systemSearch.trim()) return list;
    const q = systemSearch.toLowerCase().trim();
    return list.filter((v) => v.name.toLowerCase().includes(q) || v.lang.toLowerCase().includes(q));
  }, [voices, vietnameseVoices, systemSearch]);

  // Handle Preview Audio. Handlers are stable so the memoised rows only re-render when their own state changes.
  const markPreviewing = useCallback((uri: string, ms: number) => {
    setPreviewingURI(uri);
    setTimeout(() => {
      setPreviewingURI((current) => (current === uri ? null : current));
    }, ms);
  }, []);

  const handlePreviewEdgeVoice = useCallback((voice: RowVoice) => {
    markPreviewing(voice.id, 4500);
    const sample = (voice.lang || 'vi').startsWith('vi')
      ? `Xin chào! Tôi là ${voice.shortName}, giọng đọc AI Studio tự nhiên 24 kilô héc trên AudioEpub.`
      : `Hello! I am ${voice.shortName}, reading your audiobook with crystal clear studio quality.`;
    onPreviewVoice(voice.id, sample);
  }, [markPreviewing, onPreviewVoice]);

  const handlePreviewKokoroVoice = useCallback((voice: RowVoice) => {
    markPreviewing(voice.id, 4500);
    const sample = voice.id.includes('af_heart')
      ? `Hello! I am Heart from Kokoro-82M, running 100% inside your browser.`
      : `Xin chào! Tôi là ${voice.shortName}, giọng đọc Kokoro AI chạy trực tiếp 100% trên trình duyệt của bạn.`;
    onPreviewVoice(voice.id, sample);
  }, [markPreviewing, onPreviewVoice]);

  const handlePreviewVieNeuVoice = useCallback((voice: RowVoice) => {
    markPreviewing(voice.id, 4500);
    const sample = `Xin chào! Tôi là ${voice.shortName}, giọng đọc VieNeu 48 kilô héc độ nét cao, truyền cảm hứng cho từng trang sách.`;
    onPreviewVoice(voice.id, sample);
  }, [markPreviewing, onPreviewVoice]);

  const handlePreviewSystemVoice = useCallback((voice: SpeechSynthesisVoice) => {
    markPreviewing(voice.voiceURI, 4000);
    const info = formatVoiceInfo(voice);
    const sample = `Xin chào! Tôi là ${info.displayName}, giọng đọc trình duyệt trên AudioEpub.`;
    onPreviewVoice(voice.voiceURI, sample);
  }, [markPreviewing, onPreviewVoice]);

  // Select Handlers
  const handleSelectEdgeVoice = useCallback((voice: RowVoice) => {
    setSelectedVoiceURI(voice.id);
    setTtsEngine('edge');
    setEngineMode('edge');
    message.success(`Đã chọn: ${voice.name}`);
    onClose();
  }, [setSelectedVoiceURI, setTtsEngine, setEngineMode, onClose]);

  const handleSelectKokoroVoice = useCallback((voice: RowVoice) => {
    setSelectedVoiceURI(voice.id);
    setTtsEngine('kokoro');
    setEngineMode('kokoro');
    message.success(`Đã chọn: ${voice.name}`);
    onClose();
  }, [setSelectedVoiceURI, setTtsEngine, setEngineMode, onClose]);

  const handleSelectVieNeuVoice = useCallback((voice: RowVoice) => {
    setSelectedVoiceURI(voice.id);
    setTtsEngine('vieneu');
    setEngineMode('vieneu');
    message.success(`Đã chọn: ${voice.name}`);
    onClose();
  }, [setSelectedVoiceURI, setTtsEngine, setEngineMode, onClose]);

  const handleSelectSystemVoice = useCallback((voice: SpeechSynthesisVoice) => {
    setSelectedVoiceURI(voice.voiceURI);
    setTtsEngine('webspeech');
    setEngineMode('system');
    const info = formatVoiceInfo(voice);
    message.success(`Đã chọn: ${info.displayName}`);
    onClose();
  }, [setSelectedVoiceURI, setTtsEngine, setEngineMode, onClose]);

  return (
    <Modal
      open={open}
      onCancel={onClose}
      footer={null}
      title={
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div
            style={{
              width: 36,
              height: 36,
              borderRadius: '50%',
              background: 'var(--primary)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--on-primary)',
              fontSize: 18,
            }}
          >
            <CustomerServiceOutlined />
          </div>
          <div>
            <div style={{ fontWeight: 700, fontSize: 17, color: 'var(--text)' }}>
              Trung Tâm Giọng Đọc Sách
            </div>
            <div style={{ fontSize: 12, color: 'var(--muted)', fontWeight: 400 }}>
              Công nghệ TTS Đa Động Cơ • Studio Neural 24kHz • Kokoro WebGPU Client • VieNeu 48kHz
            </div>
          </div>
        </div>
      }
      width={760}
      styles={{
        body: { maxHeight: '74vh', overflowY: 'auto', paddingRight: 6 },
      }}
      destroyOnHidden
    >
      <Tabs
        destroyOnHidden
        activeKey={serverAvailable === false && SERVER_TABS.includes(activeTab) ? 'system' : activeTab}
        onChange={setActiveTab}
        style={{ marginTop: 8 }}
        items={[
          // TAB 1: EDGE STUDIO NEURAL
          {
            key: 'edge',
            label: (
              <span style={{ fontSize: 14, fontWeight: 600 }}>
                🌟 Giọng AI Studio (Khuyên dùng)
              </span>
            ),
            children: (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <Card
                  size="small"
                  style={{
                    background: 'var(--surface-alt)',
                    borderColor: 'var(--border)',
                    borderRadius: 10,
                  }}
                >
                  <Space direction="vertical" size={4} style={{ width: '100%' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <StarFilled style={{ color: '#faad14', fontSize: 16 }} />
                      <span style={{ fontWeight: 600, color: 'var(--text)', fontSize: 14 }}>
                        Microsoft Studio Neural (24kHz HD Audio)
                      </span>
                      <Tag color="cyan" style={{ borderRadius: 10, fontWeight: 600 }}>
                        0MB Download
                      </Tag>
                      <Tag color="green" style={{ borderRadius: 10, fontWeight: 600 }}>
                        100% Miễn Phí
                      </Tag>
                    </div>
                    <Text style={{ fontSize: 12, color: 'var(--muted)' }}>
                      Công nghệ tổng hợp âm thanh giọng nói thế hệ mới: Đọc truyền cảm, ngắt nghỉ đúng ngữ điệu dấu câu tiếng Việt, không bị rè hoặc mất dấu. Hỗ trợ chạy ngầm mượt mà trên iPhone, Android và Máy tính.
                    </Text>
                  </Space>
                </Card>

                <TTSServerSetting />

                <Input.Search
                  placeholder="Tìm kiếm giọng đọc (Hoài My, Nam Minh, Jenny, Bắc, Nam...)"
                  allowClear
                  value={edgeSearch}
                  onChange={(e) => setEdgeSearch(e.target.value)}
                  style={{ borderRadius: 8 }}
                />

                <div>
                  {filteredEdgeVoices.length === 0 && <div style={EMPTY_STYLE}>Không tìm thấy giọng phù hợp</div>}
                  {filteredEdgeVoices.map((voice) => (
                    <VoiceRow
                      key={voice.id}
                      voice={voice}
                      accent={ACCENTS.edge}
                      isSelected={selectedVoiceURI === voice.id}
                      isPreviewing={previewingURI === voice.id}
                      onPreview={handlePreviewEdgeVoice}
                      onSelect={handleSelectEdgeVoice}
                    />
                  ))}
                </div>
              </div>
            ),
          },

          // TAB 2: KOKORO TTS (100% CLIENT-SIDE WEBGPU/WASM)
          {
            key: 'kokoro',
            label: (
              <span style={{ fontSize: 14, fontWeight: 600 }}>
                🌸 Kokoro AI (100% Client-side)
              </span>
            ),
            children: (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <Card
                  size="small"
                  style={{
                    background: 'var(--surface-alt)',
                    borderColor: 'var(--border)',
                    borderRadius: 10,
                  }}
                >
                  <Space direction="vertical" size={6} style={{ width: '100%' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <ThunderboltFilled style={{ color: 'var(--primary)', fontSize: 18 }} />
                        <span style={{ fontWeight: 700, color: 'var(--text)', fontSize: 14 }}>
                          Kokoro-82M ONNX (100% In-Browser WebGPU)
                        </span>
                      </div>
                      <Space size={6}>
                        {isKokoroReady ? (
                          <Tag icon={<CheckCircleFilled />} color="success" style={{ fontWeight: 600, borderRadius: 10 }}>
                            Đã sẵn sàng trên máy (WebGPU)
                          </Tag>
                        ) : (
                          <Tag color="magenta" style={{ fontWeight: 600, borderRadius: 10 }}>
                            Mô hình ~85MB
                          </Tag>
                        )}
                        <Tag color="blue" style={{ borderRadius: 10 }}>
                          Chạy Offline 100%
                        </Tag>
                      </Space>
                    </div>

                    <Text style={{ fontSize: 12, color: 'var(--muted)' }}>
                      Công nghệ WebGPU/WASM đưa trí tuệ nhân tạo chạy hoàn toàn bên trong trình duyệt máy khách (Client-side). Không gửi văn bản ra ngoài máy chủ, hoàn toàn riêng tư, đọc sách ngay cả khi máy bay không có mạng internet.
                    </Text>

                    {/* Download Card if not downloaded */}
                    {!isKokoroReady && (
                      <div
                        style={{
                          marginTop: 6,
                          padding: '10px 14px',
                          background: 'var(--surface)',
                          borderRadius: 8,
                          border: '1px solid var(--border)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 12,
                        }}
                      >
                        <div style={{ flex: 1 }}>
                          <div style={{ fontWeight: 600, fontSize: 13, color: 'var(--text)' }}>
                            Tải mô hình Kokoro (~85MB) về trình duyệt
                          </div>
                          <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                            Chỉ tải một lần duy nhất, mô hình được lưu vĩnh viễn trong CacheStorage.
                          </div>
                          {isDownloadingKokoro && (
                            <Progress
                              percent={kokoroProgress}
                              size="small"
                              status="active"
                              strokeColor="var(--primary)"
                              style={{ marginTop: 6 }}
                            />
                          )}
                        </div>

                        <Button
                          type="primary"
                          icon={isDownloadingKokoro ? <LoadingOutlined /> : <CloudDownloadOutlined />}
                          loading={isDownloadingKokoro}
                          onClick={() => {
                            if (onDownloadKokoroModel) {
                              onDownloadKokoroModel().then(() => {
                                message.success('Đã nạp xong mô hình Kokoro vào máy!');
                              }).catch(() => {
                                message.error('Không thể tải mô hình Kokoro. Vui lòng thử lại!');
                              });
                            }
                          }}
                          style={{
                            background: 'var(--primary)',
                            border: 'none',
                            fontWeight: 600,
                            borderRadius: 6,
                          }}
                        >
                          {isDownloadingKokoro ? `Đang tải ${kokoroProgress}%` : 'Tải mô hình (85MB)'}
                        </Button>
                      </div>
                    )}
                  </Space>
                </Card>

                <Input.Search
                  placeholder="Tìm kiếm giọng Kokoro (Diễm Trinh, Mai Linh, Hưng Thịnh...)"
                  allowClear
                  value={kokoroSearch}
                  onChange={(e) => setKokoroSearch(e.target.value)}
                  style={{ borderRadius: 8 }}
                />

                <div>
                  {filteredKokoroVoices.length === 0 && <div style={EMPTY_STYLE}>Không tìm thấy giọng phù hợp</div>}
                  {filteredKokoroVoices.map((voice) => (
                    <VoiceRow
                      key={voice.id}
                      voice={voice}
                      accent={ACCENTS.kokoro}
                      isSelected={selectedVoiceURI === voice.id}
                      isPreviewing={previewingURI === voice.id}
                      onPreview={handlePreviewKokoroVoice}
                      onSelect={handleSelectKokoroVoice}
                    />
                  ))}
                </div>
              </div>
            ),
          },

          // TAB 3: VIENEU-TTS (48KHZ ULTRA HD)
          {
            key: 'vieneu',
            label: (
              <span style={{ fontSize: 14, fontWeight: 600 }}>
                🚀 VieNeu-TTS (48kHz Ultra HD)
              </span>
            ),
            children: (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <Card
                  size="small"
                  style={{
                    background: 'var(--surface-alt)',
                    borderColor: 'var(--border)',
                    borderRadius: 10,
                  }}
                >
                  <Space direction="vertical" size={4} style={{ width: '100%' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <FireFilled style={{ color: 'var(--primary)', fontSize: 18 }} />
                      <span style={{ fontWeight: 700, color: 'var(--text)', fontSize: 14 }}>
                        VieNeu-TTS (48kHz Studio Master Audio)
                      </span>
                      <Tag color="cyan" style={{ borderRadius: 10, fontWeight: 600 }}>
                        Độ phân giải 48kHz
                      </Tag>
                      <Tag color="geekblue" style={{ borderRadius: 10, fontWeight: 600 }}>
                        Ngữ điệu biểu cảm
                      </Tag>
                    </div>
                    <Text style={{ fontSize: 12, color: 'var(--muted)' }}>
                      Công nghệ tổng hợp giọng nói tiếng Việt độ phân giải 48kHz cao nhất hiện nay, mô phỏng chính xác thanh điệu, dấu câu và cảm xúc người đọc sách chuyên nghiệp. Hỗ trợ hàng đợi Lookahead đệm trước câu tiếp theo với độ trễ chuyển đổi 0ms.
                    </Text>
                  </Space>
                </Card>

                <VieNeuModeSwitch />

                <Input.Search
                  placeholder="Tìm kiếm giọng VieNeu (Mai Anh, Thiện Minh, Ngọc Huyền...)"
                  allowClear
                  value={vieneuSearch}
                  onChange={(e) => setVieNeuSearch(e.target.value)}
                  style={{ borderRadius: 8 }}
                />

                <div>
                  {filteredVieNeuVoices.length === 0 && <div style={EMPTY_STYLE}>Không tìm thấy giọng phù hợp</div>}
                  {filteredVieNeuVoices.map((voice) => (
                    <VoiceRow
                      key={voice.id}
                      voice={voice}
                      accent={ACCENTS.vieneu}
                      isSelected={selectedVoiceURI === voice.id}
                      isPreviewing={previewingURI === voice.id}
                      onPreview={handlePreviewVieNeuVoice}
                      onSelect={handleSelectVieNeuVoice}
                    />
                  ))}
                </div>
              </div>
            ),
          },

          // TAB 4: SYSTEM WEB SPEECH VOICES
          {
            key: 'system',
            label: (
              <span style={{ fontSize: 14, fontWeight: 500 }}>
                📱 Giọng Trình Duyệt (Web Speech)
              </span>
            ),
            children: (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <Alert
                  type="info"
                  showIcon
                  message="Dự phòng Ngoại tuyến (Offline)"
                  description="Các giọng đọc tích hợp sẵn trên thiết bị của bạn. Sử dụng khi không có mạng internet hoặc ở chế độ tiết kiệm dữ liệu."
                  style={{ borderRadius: 8 }}
                />

                {/* Server tabs are hidden while no server is reachable, so the address field must live here too */}
                {serverAvailable === false && <TTSServerSetting />}

                <Input.Search
                  placeholder="Tìm kiếm giọng trình duyệt..."
                  allowClear
                  value={systemSearch}
                  onChange={(e) => setSystemSearch(e.target.value)}
                  style={{ borderRadius: 8 }}
                />

                <div>
                  <div
                    style={{
                      fontSize: 13,
                      fontWeight: 600,
                      color: 'var(--muted)',
                      marginBottom: 8,
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                    }}
                  >
                    <span>🇻🇳 Giọng Tiếng Việt Trên Máy ({filteredSystemVNVoices.length})</span>
                  </div>

                  {filteredSystemVNVoices.length === 0 ? (
                    <div style={{ textAlign: 'center', padding: '16px', color: 'var(--muted)' }}>
                      Không tìm thấy giọng tiếng Việt nào trong hệ thống
                    </div>
                  ) : (
                    <div>
                      {filteredSystemVNVoices.map((voice) => (
                        <SystemVoiceRow
                          key={voice.voiceURI}
                          voice={voice}
                          isSelected={selectedVoiceURI === voice.voiceURI}
                          isPreviewing={previewingURI === voice.voiceURI}
                          onPreview={handlePreviewSystemVoice}
                          onSelect={handleSelectSystemVoice}
                        />
                      ))}
                    </div>
                  )}
                </div>

                {otherVoices.length > 0 && (
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--muted)', marginBottom: 8 }}>
                      <GlobalOutlined style={{ marginRight: 6 }} /> Giọng Quốc Tế ({otherVoices.length})
                    </div>
                    <div>
                      {otherVoices.slice(0, 20).map((voice) => (
                        <SystemVoiceRow
                          key={voice.voiceURI}
                          voice={voice}
                          compact
                          isSelected={selectedVoiceURI === voice.voiceURI}
                          isPreviewing={previewingURI === voice.voiceURI}
                          onPreview={handlePreviewSystemVoice}
                          onSelect={handleSelectSystemVoice}
                        />
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ),
          },
        ].filter((t) => serverAvailable !== false || !SERVER_TABS.includes(t.key))}
      />
    </Modal>
  );
};

// Memoised: App re-renders on every sentence and sleep-timer tick while this dialog is mounted.
export const VoiceModal = React.memo(VoiceModalImpl);
