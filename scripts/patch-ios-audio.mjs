// Patches the generated Capacitor iOS project (CI only) so audio keeps playing in the background:
//  - Info.plist: UIBackgroundModes = [audio]
//  - Info.plist: CFBundleShortVersionString = 1.0.<package.json nativeRevision>, so the in-app updater can tell
//    which web bundles this native shell can run (src/utils/appUpdate.ts)
//  - AppDelegate.swift: AVAudioSession category .playback, activated at launch and re-activated after interruptions
// Fails loudly if the Capacitor template changes and a patch no longer applies.
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const dir = process.argv[2] || 'ios/App/App';
const plist = `${dir}/Info.plist`;
const delegate = `${dir}/AppDelegate.swift`;

const pb = (cmd, ignoreError = false) => {
  try {
    execFileSync('/usr/libexec/PlistBuddy', ['-c', cmd, plist], { stdio: 'pipe' });
  } catch (e) {
    if (!ignoreError) throw e;
  }
};
if (process.platform === 'darwin') {
  pb('Delete :UIBackgroundModes', true);
  pb('Add :UIBackgroundModes array');
  pb('Add :UIBackgroundModes:0 string audio');
  const nativeRevision = JSON.parse(readFileSync('package.json', 'utf8')).nativeRevision ?? 1;
  pb(`Set :CFBundleShortVersionString 1.0.${nativeRevision}`);
} else {
  console.warn('Not macOS: skipping Info.plist patch (dry run)');
}

let src = readFileSync(delegate, 'utf8');
if (!src.includes('import AVFoundation')) src = src.replace('import UIKit', 'import UIKit\nimport AVFoundation');

const launch = /(didFinishLaunchingWithOptions[^\n]*->\s*Bool\s*\{\n)/;
if (!launch.test(src)) throw new Error('AppDelegate.swift: didFinishLaunchingWithOptions not found');
src = src.replace(launch, '$1        AudioSessionKeeper.start()\n');

src += `

/// Keeps the app's audio session in .playback so sound continues with the screen locked / silent switch on,
/// and re-activates it after calls, Siri or alarms interrupt playback.
final class AudioSessionKeeper {
    static func start() {
        activate()
        NotificationCenter.default.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: .main) { note in
            guard let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
                  AVAudioSession.InterruptionType(rawValue: raw) == .ended else { return }
            activate()
        }
        NotificationCenter.default.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { _ in
            activate()
        }
    }

    private static func activate() {
        let session = AVAudioSession.sharedInstance()
        do {
            try session.setCategory(.playback, mode: .spokenAudio, options: [])
            try session.setActive(true)
        } catch {
            NSLog("AudioSessionKeeper: \(error)")
        }
    }
}
`;
writeFileSync(delegate, src);
if (!readFileSync(delegate, 'utf8').includes('AudioSessionKeeper.start()')) throw new Error('patch failed');
console.log('iOS audio patch applied');
