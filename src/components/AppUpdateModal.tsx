import React, { useState } from 'react';
import { Alert, Button, Modal, Progress, Space, Typography } from 'antd';
import { APP_VERSION, checkForUpdate, installUpdate, type UpdateCheck } from '../utils/appUpdate';

const { Text } = Typography;

interface Props {
  open: boolean;
  onClose: () => void;
}

/** Menu > Cập nhật ứng dụng: checks GitHub Releases for a newer web bundle and installs it in place. */
export const AppUpdateModal: React.FC<Props> = ({ open, onClose }) => {
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<UpdateCheck | null>(null);
  const [percent, setPercent] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const check = async () => {
    setChecking(true);
    setError(null);
    setResult(null);
    setResult(await checkForUpdate());
    setChecking(false);
  };

  const install = async () => {
    if (result?.status !== 'available') return;
    setPercent(0);
    setError(null);
    try {
      await installUpdate(result.manifest, setPercent); // reloads the app when done
    } catch (e) {
      setPercent(null);
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const installing = percent !== null;

  return (
    <Modal
      open={open}
      onCancel={installing ? undefined : onClose}
      closable={!installing}
      maskClosable={!installing}
      footer={null}
      title="Cập nhật ứng dụng"
      destroyOnHidden
      centered
    >
      <Space direction="vertical" size={12} style={{ width: '100%' }}>
        <Text>
          Phiên bản hiện tại: <Text strong>v{APP_VERSION}</Text>
        </Text>

        {result?.status === 'uptodate' && <Alert type="success" showIcon message="Bạn đang dùng bản mới nhất." />}
        {result?.status === 'available' && (
          <Alert
            type="info"
            showIcon
            message={`Có bản mới: v${result.manifest.version}`}
            description={result.manifest.notes}
          />
        )}
        {result?.status === 'needs-native' && (
          <Alert
            type="warning"
            showIcon
            message={`Bản v${result.manifest.version} cần cài lại file IPA`}
            description="Bản này có thay đổi ở phần lõi của ứng dụng nên không cập nhật qua nút được. Tải file IPA mới trên trang Releases rồi cài như lần đầu."
          />
        )}
        {result?.status === 'error' && (
          <Alert type="error" showIcon message="Không kiểm tra được" description={result.message} />
        )}
        {error && <Alert type="error" showIcon message="Cập nhật thất bại" description={error} />}

        {installing && <Progress percent={Math.round(percent ?? 0)} status="active" />}

        <Space>
          <Button onClick={check} loading={checking} disabled={installing}>
            Kiểm tra cập nhật
          </Button>
          {result?.status === 'available' && (
            <Button type="primary" onClick={install} loading={installing}>
              Cập nhật ngay
            </Button>
          )}
        </Space>
        <Text type="secondary" style={{ fontSize: 12 }}>
          Dữ liệu sách và cài đặt được giữ nguyên. Nếu bản mới không khởi động được, ứng dụng tự quay về bản cũ.
        </Text>
      </Space>
    </Modal>
  );
};
