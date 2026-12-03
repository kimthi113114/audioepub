import React from 'react';
import { Drawer, Segmented, Slider, Button, Typography } from 'antd';
import { useSettingsStore } from '../store/useSettingsStore';

const { Text } = Typography;

const SANS = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
const SERIF = 'Georgia, "Times New Roman", "Noto Serif", serif';

interface Props {
  open: boolean;
  onClose: () => void;
}

const Row: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div style={{ marginBottom: 20 }}>
    <Text type="secondary" style={{ fontSize: 12, display: 'block', marginBottom: 8 }}>
      {label}
    </Text>
    {children}
  </div>
);

/** "Aa" sheet: theme, scroll/page mode, font size, line height, typeface. */
export const ReaderSettingsSheet: React.FC<Props> = ({ open, onClose }) => {
  const {
    theme, setTheme, readingMode, setReadingMode, fontSize, setFontSize,
    lineHeight, setLineHeight, fontFamily, setFontFamily, textAlign, setTextAlign,
    readingWidth, setReadingWidth, paddingX, setPaddingX, paddingTop, setPaddingTop,
    paddingBottom, setPaddingBottom,
  } = useSettingsStore();
  // Dragging only updates the label; the store (and so the book layout) changes once on release.
  const [draftWidth, setDraftWidth] = React.useState<number | null>(null);
  const shownWidth = draftWidth ?? readingWidth;
  const [draftPad, setDraftPad] = React.useState<{ x?: number; top?: number; bottom?: number }>({});
  const shownX = draftPad.x ?? paddingX;
  const shownTop = draftPad.top ?? paddingTop;
  const shownBottom = draftPad.bottom ?? paddingBottom;
  const padSlider = (
    key: 'x' | 'top' | 'bottom', label: string, value: number, min: number, max: number, commit: (v: number) => void,
  ) => (
    <Slider
      min={min}
      max={max}
      step={2}
      value={value}
      onChange={(v) => setDraftPad((d) => ({ ...d, [key]: v }))}
      onChangeComplete={(v) => { commit(v); setDraftPad((d) => ({ ...d, [key]: undefined })); }}
      ariaLabelForHandle={label}
    />
  );

  return (
    <Drawer
      placement={typeof window !== 'undefined' && window.innerWidth >= 992 ? 'right' : 'bottom'}
      open={open}
      onClose={onClose}
      size={typeof window !== 'undefined' && window.innerWidth >= 992 ? 'default' : '68dvh'}
      width={380}
      title="Hiển thị"
      styles={{ body: { padding: '16px 20px', paddingBottom: 'calc(var(--sab, 0px) + 16px)' } }}
    >
      <Row label="Giao diện">
        <Segmented
          block
          size="large"
          value={theme}
          onChange={(v) => setTheme(v as typeof theme)}
          options={[
            { label: 'Sáng', value: 'light' },
            { label: 'Sepia', value: 'sepia' },
            { label: 'Tối', value: 'dark' },
          ]}
        />
      </Row>
      <Row label="Kiểu đọc">
        <Segmented
          block
          size="large"
          value={readingMode}
          onChange={(v) => setReadingMode(v as typeof readingMode)}
          options={[
            { label: 'Cuộn dọc', value: 'continuous' },
            { label: 'Lật trang', value: 'paginated' },
          ]}
        />
      </Row>
      <Row label={`Cỡ chữ: ${fontSize}px`}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <Button aria-label="Giảm cỡ chữ" onClick={() => setFontSize(Math.max(14, fontSize - 2))} style={{ width: 44, height: 44 }}>A-</Button>
          <Slider style={{ flex: 1 }} min={14} max={32} step={2} value={fontSize} onChange={setFontSize} />
          <Button aria-label="Tăng cỡ chữ" onClick={() => setFontSize(Math.min(32, fontSize + 2))} style={{ width: 44, height: 44 }}>A+</Button>
        </div>
      </Row>
      <Row label={`Chiều rộng vùng đọc: ${shownWidth}px`}>
        <Slider
          min={480}
          max={1600}
          step={20}
          value={shownWidth}
          onChange={setDraftWidth}
          onChangeComplete={(v) => { setReadingWidth(v); setDraftWidth(null); }}
          ariaLabelForHandle="Chiều rộng vùng đọc"
        />
        <Text type="secondary" style={{ fontSize: 12 }}>
          Tự co vừa màn hình trên điện thoại.
        </Text>
      </Row>
      <Row label={`Lề trái/phải: ${shownX}px`}>
        {padSlider('x', 'Lề trái phải', shownX, 8, 64, setPaddingX)}
      </Row>
      <Row label={`Lề trên: ${shownTop}px`}>
        {padSlider('top', 'Lề trên', shownTop, 0, 80, setPaddingTop)}
        <Text type="secondary" style={{ fontSize: 12 }}>
          Đã tự tránh thanh trạng thái của iPhone; đây là lề thêm.
        </Text>
      </Row>
      <Row label={`Lề dưới: ${shownBottom}px`}>
        {padSlider('bottom', 'Lề dưới', shownBottom, 16, 160, setPaddingBottom)}
      </Row>
      <Row label={`Giãn dòng: ${lineHeight.toFixed(1)}`}>
        <Slider min={1.4} max={2.4} step={0.1} value={lineHeight} onChange={setLineHeight} />
      </Row>
      <Row label="Canh lề">
        <Segmented
          block
          size="large"
          value={textAlign || 'justify'}
          onChange={(v) => setTextAlign(v as 'left' | 'justify')}
          options={[
            { label: 'Canh đều (Sách in)', value: 'justify' },
            { label: 'Căn trái', value: 'left' },
          ]}
        />
      </Row>
      <Row label="Phông chữ">
        <Segmented
          block
          size="large"
          value={fontFamily === SERIF ? 'serif' : 'sans'}
          onChange={(v) => setFontFamily(v === 'serif' ? SERIF : SANS)}
          options={[
            { label: 'Không chân', value: 'sans' },
            { label: 'Có chân', value: 'serif' },
          ]}
        />
      </Row>
    </Drawer>
  );
};
