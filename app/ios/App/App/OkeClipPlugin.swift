import UIKit
import Capacitor
import AVFoundation
import Photos

// The app's root screen: Capacitor's own, plus the OkeClip plugin below (registered here because it lives in
// the app, not in an npm package). SceneDelegate creates this instead of a plain CAPBridgeViewController.
class OkeBridgeViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(OkeClipPlugin())
    }
}

// OkeClip: finishing touches for clips made with the "Film them" camera (site/src/cam.js).
//   convert({ path })        -> { path }  re-encodes a recorded clip to a standard MP4 (H.264 video, AAC sound)
//                                        that Instagram, TikTok and Snapchat take without trouble.
//   save({ path, kind })     -> {}        saves a video or photo to the photo library (add-only access).
// Everything stays on the phone: nothing here uploads anything.
@objc(OkeClipPlugin)
public class OkeClipPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "OkeClipPlugin"
    public let jsName = "OkeClip"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "convert", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "save", returnType: CAPPluginReturnPromise)
    ]

    private func fileURL(_ s: String?) -> URL? {
        guard let s = s, !s.isEmpty else { return nil }
        if s.hasPrefix("file://") { return URL(string: s) }
        return URL(fileURLWithPath: s)
    }

    @objc func convert(_ call: CAPPluginCall) {
        guard let input = fileURL(call.getString("path")) else { call.reject("No clip"); return }
        let asset = AVURLAsset(url: input)
        guard let export = AVAssetExportSession(asset: asset, presetName: AVAssetExportPresetHighestQuality) else {
            call.reject("This clip can't be converted"); return
        }
        let out = FileManager.default.temporaryDirectory.appendingPathComponent("oke-night-\(Int(Date().timeIntervalSince1970)).mp4")
        try? FileManager.default.removeItem(at: out)
        export.outputURL = out
        export.outputFileType = .mp4
        export.shouldOptimizeForNetworkUse = true
        export.exportAsynchronously {
            if export.status == .completed {
                call.resolve(["path": out.absoluteString])
            } else {
                call.reject("Convert failed: \(export.error?.localizedDescription ?? "unknown")")
            }
        }
    }

    @objc func save(_ call: CAPPluginCall) {
        guard let url = fileURL(call.getString("path")) else { call.reject("No file"); return }
        let isVideo = call.getString("kind") != "photo"
        PHPhotoLibrary.requestAuthorization(for: .addOnly) { status in
            guard status == .authorized || status == .limited else {
                call.reject("Photos access is off. Turn it on in Settings > Oke Night > Photos.", "denied"); return
            }
            PHPhotoLibrary.shared().performChanges({
                if isVideo {
                    PHAssetCreationRequest.creationRequestForAssetFromVideo(atFileURL: url)
                } else {
                    PHAssetCreationRequest.creationRequestForAssetFromImage(atFileURL: url)
                }
            }) { ok, err in
                if ok { call.resolve() } else { call.reject("Couldn't save: \(err?.localizedDescription ?? "unknown")") }
            }
        }
    }
}
