// Generated from the Hugging Face snapshot dogenthq/KorvaTTS (Apache-2.0). Sizes and SHA-256 let the downloader
// verify every file; the revision is pinned so a later upstream change cannot break the pipeline silently.
export interface KorvaFileInfo {
  path: string;
  size: number;
  sha256: string;
}

export const KORVA_REPO = 'dogenthq/KorvaTTS';
export const KORVA_REVISION = 'e5c8c218e93c1d8daa53bfe0e62b8fbc5a5e991d';
export const KORVA_DEFAULT_BASE_URL = `https://huggingface.co/${KORVA_REPO}/resolve/${KORVA_REVISION}/`;

export const KORVA_FILES: KorvaFileInfo[] = [
  { path: 'onnx/duration_predictor.onnx', size: 3573391, sha256: 'c59dd540d003e781f55efc3f39807ad9939164a34dbc74eb05f39ab41b4632d7' },
  { path: 'onnx/text_encoder.onnx', size: 35678255, sha256: '4522eea5c39f68c101f27fc14758cc65311a4abfc64500ddf32e6d582de5daab' },
  { path: 'onnx/tts.json', size: 8493, sha256: 'd9b6bd2844a45ecccfd521b2defeaf74d45ea23e8cc099b980c1e0198c7f2365' },
  { path: 'onnx/unicode_indexer.json', size: 277676, sha256: '9bf7346e43883a81f8645c81224f786d43c5b57f3641f6e7671a7d6c493cb24f' },
  { path: 'onnx/vector_estimator.onnx', size: 256700640, sha256: 'f7a5abb7feca5e657977781953cd30997869eb54363bdcc729e848b4c7ca2702' },
  { path: 'onnx/vocoder.onnx', size: 101426104, sha256: '7d305c4cc06e9cd2ac47834d90e9b97b69df316cbda75682dd0f4c17d289324f' },
  { path: 'voice_styles/bao_kim.json', size: 271241, sha256: '89cd8c7d9c834118b523d04ba8d556e7664fc9c3fc7fd5247194355d2561234b' },
  { path: 'voice_styles/gia_bao.json', size: 271907, sha256: 'c6e04d3219695fd0f76ad7602c572c0a10d2d4750237e46ec68b57befc3d1e74' },
  { path: 'voice_styles/hoang_nam.json', size: 271277, sha256: 'e18fbef2e3b85ca3a883c019031dcb135f3d52f75a75678d95d677b05e61c77a' },
  { path: 'voice_styles/huu_dat.json', size: 271469, sha256: '508256f14e4bd71971ba2dcde1f0c828b12ad50b1852f43f6f758728a643c112' },
  { path: 'voice_styles/khanh_vy.json', size: 270909, sha256: '8fae3454ffb773fc0cbcdbe75625c4f2779b9a657d485416835287a95b673e8e' },
  { path: 'voice_styles/ngoc_huyen.json', size: 273504, sha256: '9acca9036984db64c5dc72d79e5ec685354bd6f9676827c9e5839c72e2c1adeb' },
  { path: 'voice_styles/phuong_linh.json', size: 271332, sha256: 'a79ea59ad370023e34f24da9e4feafb748262e0800d070f8d84f7776beef7dbb' },
  { path: 'voice_styles/quang_huy.json', size: 271867, sha256: 'f58c5ad23292b04f5d3dc4588babcd45d5e4e095e5f02fc10891764618c3f163' },
  { path: 'voice_styles/quynh_nhu.json', size: 271427, sha256: '3f41b6c46dd0f480989fce0a1060143310ebbc0c19e56e1dc2ccbafbf8ff973e' },
  { path: 'voice_styles/thanh_phong.json', size: 270538, sha256: 'a41e410887d029480f36c154a11e0df951f621e0d6bc7efaffe923aecc105ec9' },
];

export const KORVA_TOTAL_BYTES = KORVA_FILES.reduce((sum, f) => sum + f.size, 0);

/** Voice ids = the file stems in voice_styles/. */
export const KORVA_VOICES: string[] = KORVA_FILES.filter((f) => f.path.startsWith('voice_styles/')).map((f) =>
  f.path.slice('voice_styles/'.length, -'.json'.length)
);
