import React, { useState, useMemo } from 'react';
import { SERVER_TABS, useServerAvailable } from '../utils/serverStatus';
import {
  Drawer,
  Tabs,
  List,
  Button,
  Tag,
  Typography,
  Space,
  Input,
  Alert,
  Card,
  message,
} from 'antd';
import {
  PlayCircleOutlined,
  CheckOutlined,
  CustomerServiceFilled,
  WomanOutlined,
  ManOutlined,
  AppleOutlined,
  WindowsOutlined,
  AndroidOutlined,
  SoundOutlined,
  StarFilled,
  LoadingOutlined,
  FireFilled,
} from '@ant-design/icons';
import { useSettingsStore } from '../store/useSettingsStore';
import { formatVoiceInfo } from '../utils/voiceHelper';
import { EDGE_VOICES, type EdgeVoice } from '../services/edgeTTSService';
import { getVieNeuVoices, type VieNeuVoiceItem } from '../services/vieneuService';
import { TTSServerSetting } from './TTSServerSetting';
import { VieNeuModeSwitch } from './VieNeuModeSwitch';
import { KorvaVoicePanel } from './KorvaVoicePanel';

const { Text } = Typography;

interface VoiceDrawerProps {
  open: boolean;
  onClose: () => void;
  voices: SpeechSynthesisVoice[];
  vietnameseVoices: SpeechSynthesisVoice[];
  onPreviewVoice: (voiceURI: string, sampleText?: string) => void;
}

// Simple-first ordering: recommended, on-device, then advanced engines
const TAB_ORDER = ["edge", "system", "korva", "vieneu"];

export const VoiceDrawer: React.FC<VoiceDrawerProps> = ({
  open,
  onClose,
  voices: _voices,
  vietnameseVoices,
  onPreviewVoice,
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
    if (!systemSearch.trim()) return vietnameseVoices;
    const q = systemSearch.toLowerCase().trim();
    return vietnameseVoices.filter(
      (v) => v.name.toLowerCase().includes(q) || v.lang.toLowerCase().includes(q)
    );
  }, [vietnameseVoices, systemSearch]);

  // Handle Preview Audio
  const handlePreviewEdgeVoice = (voice: EdgeVoice) => {
    setPreviewingURI(voice.id);
    const sample = voice.lang.startsWith('vi')
      ? `Xin chào! Tôi là ${voice.shortName}, giọng đọc AI Studio tự nhiên 24 kilô héc trên AudioEpub.`
      : `Hello! I am ${voice.shortName}, reading your audiobook with crystal clear studio quality.`;
    onPreviewVoice(voice.id, sample);

    setTimeout(() => {
      setPreviewingURI((current) => (current === voice.id ? null : current));
    }, 4500);
  };

  const handlePreviewVieNeuVoice = (voice: VieNeuVoiceItem) => {
    setPreviewingURI(voice.id);
    const sample = `Xin chào! Tôi là ${voice.shortName}, giọng đọc VieNeu 48 kilô héc độ nét cao, truyền cảm hứng cho từng trang sách.`;
    onPreviewVoice(voice.id, sample);

    setTimeout(() => {
      setPreviewingURI((current) => (current === voice.id ? null : current));
    }, 4500);
  };

  const handlePreviewSystemVoice = (voice: SpeechSynthesisVoice) => {
    setPreviewingURI(voice.voiceURI);
    const info = formatVoiceInfo(voice);
    const sample = `Xin chào! Tôi là ${info.displayName}, giọng đọc trình duyệt trên AudioEpub.`;
    onPreviewVoice(voice.voiceURI, sample);

    setTimeout(() => {
      setPreviewingURI((current) => (current === voice.voiceURI ? null : current));
    }, 4000);
  };

  // Select Handlers
  const handleSelectEdgeVoice = (voice: EdgeVoice) => {
    setSelectedVoiceURI(voice.id);
    setTtsEngine('edge');
    setEngineMode('edge');
    message.success(`Đã chọn: ${voice.name}`);
    onClose();
  };

  const handleSelectVieNeuVoice = (voice: VieNeuVoiceItem) => {
    setSelectedVoiceURI(voice.id);
    setTtsEngine('vieneu');
    setEngineMode('vieneu');
    message.success(`Đã chọn: ${voice.name}`);
    onClose();
  };

  const handleSelectSystemVoice = (voice: SpeechSynthesisVoice) => {
    setSelectedVoiceURI(voice.voiceURI);
    setTtsEngine('webspeech');
    setEngineMode('system');
    const info = formatVoiceInfo(voice);
    message.success(`Đã chọn: ${info.displayName}`);
    onClose();
  };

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

  return (
    <Drawer
      open={open}
      onClose={onClose}
      placement="bottom"
      height="78vh"
      title={
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <CustomerServiceFilled style={{ color: 'var(--primary)', fontSize: 18 }} />
          <span style={{ fontWeight: 700, fontSize: 16 }}>Chọn Giọng Đọc Sách</span>
        </div>
      }
      styles={{
        header: { padding: '12px 16px', borderBottom: '1px solid var(--border)' },
        body: { padding: '12px 14px', overflowY: 'auto' },
      }}
      rootStyle={{ borderRadius: '16px 16px 0 0' }}
      destroyOnClose
    >
      <Tabs
        activeKey={serverAvailable === false && SERVER_TABS.includes(activeTab) ? 'system' : activeTab}
        onChange={setActiveTab}
        size="small"
        items={([
          // TAB 1: EDGE STUDIO NEURAL
          {
            key: 'edge',
            label: (
              <span style={{ fontSize: 13, fontWeight: 600 }}>
                🌟 Khuyên dùng
              </span>
            ),
            children: (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <Card
                  size="small"
                  style={{
                    background: 'var(--surface-alt)',
                    borderColor: 'var(--border)',
                    borderRadius: 8,
                  }}
                >
                  <Space direction="vertical" size={2} style={{ width: '100%' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <StarFilled style={{ color: '#faad14', fontSize: 14 }} />
                      <span style={{ fontWeight: 600, color: 'var(--text)', fontSize: 13 }}>
                        Microsoft Studio Neural (24kHz HD)
                      </span>
                    </div>
                    <Text style={{ fontSize: 11, color: 'var(--muted)' }}>
                      Giọng đọc tự nhiên chất lượng cao nhất, 0MB tải về, hỗ trợ chạy ngầm màn hình khóa iOS Safari.
                    </Text>
                  </Space>
                </Card>

                <TTSServerSetting />

                <Input.Search
                  placeholder="Tìm giọng (Hoài My, Nam Minh...)"
                  allowClear
                  value={edgeSearch}
                  onChange={(e) => setEdgeSearch(e.target.value)}
                  style={{ borderRadius: 6 }}
                />

                <List
                  dataSource={filteredEdgeVoices}
                  renderItem={(voice) => {
                    const isSelected = selectedVoiceURI === voice.id;
                    const isPreviewing = previewingURI === voice.id;

                    return (
                      <List.Item
                        key={voice.id}
                        style={{
                          padding: '10px 12px',
                          borderRadius: 8,
                          marginBottom: 8,
                          background: isSelected ? 'var(--primary-soft)' : 'var(--surface-alt)',
                          border: isSelected ? '1.5px solid var(--primary)' : '1px solid var(--border)',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', gap: 10 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1, minWidth: 0 }}>
                            <div
                              style={{
                                width: 36,
                                height: 36,
                                borderRadius: '50%',
                                background: voice.gender === 'female' ? 'rgba(224, 85, 159, 0.14)' : 'var(--primary-soft)',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                flexShrink: 0,
                                border: `1px solid ${voice.gender === 'female' ? 'rgba(224, 85, 159, 0.45)' : 'var(--primary)'}`,
                              }}
                            >
                              {voice.gender === 'female' ? (
                                <WomanOutlined style={{ color: '#e0559f', fontSize: 18 }} />
                              ) : (
                                <ManOutlined style={{ color: 'var(--primary)', fontSize: 18 }} />
                              )}
                            </div>

                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                <span style={{ fontWeight: 700, fontSize: 14, color: 'var(--text)' }}>
                                  {voice.name}
                                </span>
                                <Tag color={voice.color} style={{ borderRadius: 6, fontSize: 10, padding: '0 4px' }}>
                                  {voice.region}
                                </Tag>
                              </div>
                              <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2, lineHeight: 1.3 }}>
                                {voice.description}
                              </div>
                            </div>
                          </div>

                          <Space size={6} style={{ flexShrink: 0 }}>
                            <Button
                              size="middle"
                              icon={isPreviewing ? <LoadingOutlined /> : <PlayCircleOutlined />}
                              onClick={() => handlePreviewEdgeVoice(voice)}
                              loading={isPreviewing}
                              style={{ minHeight: 38 }}
                            >
                              Thử
                            </Button>
                            <Button
                              type={isSelected ? 'primary' : 'default'}
                              size="middle"
                              icon={isSelected ? <CheckOutlined /> : undefined}
                              onClick={() => handleSelectEdgeVoice(voice)}
                              style={{ fontWeight: 600, minHeight: 38 }}
                            >
                              {isSelected ? 'Chọn' : 'Dùng'}
                            </Button>
                          </Space>
                        </div>
                      </List.Item>
                    );
                  }}
                />
              </div>
            ),
          },

          // TAB 2: VIENEU-TTS
          {
            key: 'vieneu',
            label: (
              <span style={{ fontSize: 13, fontWeight: 600 }}>
                🚀 Nâng cao: VieNeu
              </span>
            ),
            children: (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <Card
                  size="small"
                  style={{
                    background: 'var(--surface-alt)',
                    borderColor: 'var(--border)',
                    borderRadius: 8,
                  }}
                >
                  <Space direction="vertical" size={2} style={{ width: '100%' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <FireFilled style={{ color: 'var(--primary)', fontSize: 16 }} />
                      <span style={{ fontWeight: 700, color: 'var(--text)', fontSize: 13 }}>
                        VieNeu-TTS (48kHz Master HD)
                      </span>
                    </div>
                    <Text style={{ fontSize: 11, color: 'var(--muted)' }}>
                      Chất âm 48kHz trong trẻo, biểu cảm giọng nói tự nhiên hàng đầu cho sách nói tiếng Việt.
                    </Text>
                  </Space>
                </Card>

                <VieNeuModeSwitch />

                <Input.Search
                  placeholder="Tìm giọng VieNeu (Mai Anh, Thiện Minh...)"
                  allowClear
                  value={vieneuSearch}
                  onChange={(e) => setVieNeuSearch(e.target.value)}
                  style={{ borderRadius: 6 }}
                />

                <List
                  dataSource={filteredVieNeuVoices}
                  renderItem={(voice) => {
                    const isSelected = selectedVoiceURI === voice.id;
                    const isPreviewing = previewingURI === voice.id;

                    return (
                      <List.Item
                        key={voice.id}
                        style={{
                          padding: '10px 12px',
                          borderRadius: 8,
                          marginBottom: 8,
                          background: isSelected ? 'var(--primary-soft)' : 'var(--surface-alt)',
                          border: isSelected ? '1.5px solid var(--primary)' : '1px solid var(--border)',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', gap: 10 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1, minWidth: 0 }}>
                            <div
                              style={{
                                width: 36,
                                height: 36,
                                borderRadius: '50%',
                                background: voice.gender === 'female' ? 'rgba(224, 85, 159, 0.14)' : 'var(--primary-soft)',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                flexShrink: 0,
                                border: `1px solid ${voice.gender === 'female' ? 'rgba(224, 85, 159, 0.45)' : 'var(--primary)'}`,
                              }}
                            >
                              {voice.gender === 'female' ? (
                                <WomanOutlined style={{ color: '#e0559f', fontSize: 18 }} />
                              ) : (
                                <ManOutlined style={{ color: 'var(--primary)', fontSize: 18 }} />
                              )}
                            </div>

                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                <span style={{ fontWeight: 700, fontSize: 14, color: 'var(--text)' }}>
                                  {voice.name}
                                </span>
                                <Tag color={voice.color} style={{ borderRadius: 6, fontSize: 10, padding: '0 4px' }}>
                                  {voice.region}
                                </Tag>
                              </div>
                              <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2, lineHeight: 1.3 }}>
                                {voice.description}
                              </div>
                            </div>
                          </div>

                          <Space size={6} style={{ flexShrink: 0 }}>
                            <Button
                              size="middle"
                              icon={isPreviewing ? <LoadingOutlined /> : <PlayCircleOutlined />}
                              onClick={() => handlePreviewVieNeuVoice(voice)}
                              loading={isPreviewing}
                              style={{ minHeight: 38 }}
                            >
                              Thử
                            </Button>
                            <Button
                              type={isSelected ? 'primary' : 'default'}
                              size="middle"
                              icon={isSelected ? <CheckOutlined /> : undefined}
                              onClick={() => handleSelectVieNeuVoice(voice)}
                              style={{
                                fontWeight: 600,
                                minHeight: 38,
                                background: undefined,
                                borderColor: undefined,
                              }}
                            >
                              {isSelected ? 'Chọn' : 'Dùng'}
                            </Button>
                          </Space>
                        </div>
                      </List.Item>
                    );
                  }}
                />
              </div>
            ),
          },

          // TAB: KORVA (runs on the device, no server: never hidden with the server tabs)
          {
            key: 'korva',
            label: (
              <span style={{ fontSize: 13, fontWeight: 500 }}>
                📴 Offline (Korva)
              </span>
            ),
            children: <KorvaVoicePanel onSelected={onClose} />,
          },

          // TAB 3: SYSTEM VOICES
          {
            key: 'system',
            label: (
              <span style={{ fontSize: 13, fontWeight: 500 }}>
                📱 Trên máy
              </span>
            ),
            children: (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <Alert
                  type="info"
                  showIcon
                  message="Giọng đọc thiết bị (Offline)"
                  description="Sử dụng khi không có mạng."
                  style={{ borderRadius: 6, fontSize: 12 }}
                />

                {/* Server tabs are hidden while no server is reachable, so the address field must live here too */}
                {serverAvailable === false && <TTSServerSetting />}

                <Input.Search
                  placeholder="Tìm giọng trình duyệt..."
                  allowClear
                  value={systemSearch}
                  onChange={(e) => setSystemSearch(e.target.value)}
                  style={{ borderRadius: 6 }}
                />

                <List
                  dataSource={filteredSystemVNVoices}
                  renderItem={(voice) => {
                    const isSelected = selectedVoiceURI === voice.voiceURI;
                    const isPreviewing = previewingURI === voice.voiceURI;
                    const info = formatVoiceInfo(voice);

                    return (
                      <List.Item
                        key={voice.voiceURI}
                        style={{
                          padding: '8px 10px',
                          borderRadius: 6,
                          marginBottom: 6,
                          background: isSelected ? 'var(--primary-soft)' : 'var(--surface-alt)',
                          border: isSelected ? '1px solid var(--primary)' : '1px solid var(--border)',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', gap: 8 }}>
                          <Space size={8} style={{ flex: 1, minWidth: 0 }}>
                            {renderPlatformIcon(voice.name)}
                            <div style={{ overflow: 'hidden' }}>
                              <div style={{ fontWeight: 600, fontSize: 13 }}>
                                {info.displayName}
                              </div>
                              <div style={{ fontSize: 10, color: 'var(--muted)' }}>
                                {voice.name}
                              </div>
                            </div>
                          </Space>
                          <Space size={4}>
                            <Button
                              size="small"
                              icon={isPreviewing ? <LoadingOutlined /> : <PlayCircleOutlined />}
                              onClick={() => handlePreviewSystemVoice(voice)}
                              loading={isPreviewing}
                            />
                            <Button
                              type={isSelected ? 'primary' : 'default'}
                              size="small"
                              onClick={() => handleSelectSystemVoice(voice)}
                            >
                              {isSelected ? 'Đang chọn' : 'Chọn'}
                            </Button>
                          </Space>
                        </div>
                      </List.Item>
                    );
                  }}
                />
              </div>
            ),
          },
        ]).filter((t) => serverAvailable !== false || !SERVER_TABS.includes(t.key)).sort((a, b) => TAB_ORDER.indexOf(a.key) - TAB_ORDER.indexOf(b.key))}
      />
    </Drawer>
  );
};
