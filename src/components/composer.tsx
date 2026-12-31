"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Keyboard,
  RotateCcw,
  Send,
  ShieldCheck,
  Square,
  Type,
  Video,
  X,
} from "lucide-react";
import { Notice } from "@/components/brand";
import { MAX_VIDEO_BYTES } from "@/lib/video-limits";

type InFlight = {
  id: string;
  status: string;
  messageType: string;
  draftTranslation: string | null;
  approvedText: string | null;
  jobId: string | null;
  translationStatus: string | null;
  videoUrl: string | null;
  durationLabel: string | null;
  translationMode: string | null;
  translationModel: string | null;
  error: string | null;
} | null;

type View =
  | "idle"
  | "record"
  | "capture"
  | "processing"
  | "review"
  | "failed"
  | "text"
  | "receipt"
  | "deliver";

type Receipt = {
  messageId: string;
  draft: string;
  approved: string;
  model: string;
  approvedAtLabel: string;
  videoShared: boolean;
};

const STAGES = [
  "Preparing your video",
  "Uploading securely",
  "Checking the media",
  "Sending to IRIS 5",
  "Processing your message",
  "Preparing your translation",
];

const MIME_CANDIDATES = [
  "video/mp4;codecs=avc1",
  "video/mp4",
  "video/webm;codecs=vp9",
  "video/webm;codecs=vp8",
  "video/webm",
];

const MAX_SECONDS = 180;

function pickMime(): string {
  if (typeof MediaRecorder === "undefined") return "";
  for (const mime of MIME_CANDIDATES) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return "";
}


type UploadResult = { messageId?: string; error?: string };

/** XHR upload so we can report real byte progress instead of a fake bar. */
function uploadWithProgress(
  url: string,
  form: FormData,
  onProgress: (percent: number) => void,
): Promise<UploadResult> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress(Math.min(99, Math.round((event.loaded / event.total) * 100)));
      }
    };
    xhr.onload = () => {
      let body: UploadResult = {};
      try {
        body = JSON.parse(xhr.responseText) as UploadResult;
      } catch {
        /* non-JSON response */
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(100);
        resolve(body);
      } else {
        reject(new Error(body.error ?? `Upload failed (${xhr.status}).`));
      }
    };
    xhr.onerror = () => reject(new Error("The upload could not reach SignRelay."));
    xhr.ontimeout = () => reject(new Error("The upload timed out. Try a shorter recording."));
    xhr.send(form);
  });
}

type UploadSignature = {
  cloudName: string;
  apiKey: string;
  uploadUrl: string;
  timestamp: number;
  signature: string;
  messageId: string;
  publicId: string;
  params: Record<string, string>;
};

type SignatureResponse = Partial<UploadSignature> & { error?: string; code?: string };

type CloudinaryUpload = { publicId: string; format: string; bytes: number };

/**
 * Uploads the recording straight to Cloudinary with the server-issued
 * signature. XMLHttpRequest is used because it reports real byte progress.
 */
function uploadDirectToCloudinary(
  signature: UploadSignature,
  file: File,
  onProgress: (percent: number) => void,
): Promise<CloudinaryUpload> {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    form.set("file", file);
    form.set("api_key", signature.apiKey);
    form.set("signature", signature.signature);
    for (const [key, value] of Object.entries(signature.params)) {
      form.set(key, value);
    }

    const xhr = new XMLHttpRequest();
    xhr.open("POST", signature.uploadUrl);
    xhr.timeout = 10 * 60 * 1000;
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress(Math.min(99, Math.round((event.loaded / event.total) * 100)));
      }
    };
    xhr.onload = () => {
      let body: {
        public_id?: string;
        format?: string;
        bytes?: number;
        error?: { message?: string };
      } = {};
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        /* non-JSON response */
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(100);
        resolve({
          publicId: body.public_id ?? signature.publicId,
          format: body.format ?? "",
          bytes: Number(body.bytes ?? 0),
        });
        return;
      }
      reject(new Error(body.error?.message ?? `Cloudinary rejected the upload (${xhr.status}).`));
    };
    xhr.onerror = () =>
      reject(new Error("The video could not reach Cloudinary. Check your connection and retry."));
    xhr.ontimeout = () =>
      reject(new Error("The upload timed out. Try a shorter recording."));
    xhr.send(form);
  });
}

function clock(total: number): string {
  const m = Math.floor(total / 60)
    .toString()
    .padStart(2, "0");
  const s = Math.floor(total % 60)
    .toString()
    .padStart(2, "0");
  return `${m}:${s}`;
}

export function Composer({
  conversationId,
  issueCategory,
  videoSharingConsent,
  inFlight,
  modeLabel,
  modeReason,
  mode,
  preferredContact = "either",
}: {
  conversationId: string;
  issueCategory: string;
  videoSharingConsent: boolean;
  inFlight: InFlight;
  modeLabel: string;
  modeReason: string;
  mode: "iris" | "demo";
  preferredContact?: string;
}) {
  const router = useRouter();

  const initialView: View = inFlight
    ? inFlight.status === "awaiting_review"
      ? "review"
      : inFlight.status === "approved"
        ? "deliver"
        : inFlight.status === "failed"
          ? "failed"
          : "processing"
    : preferredContact === "text"
      ? "text"
      : "idle";

  const [view, setView] = useState<View>(initialView);
  const [draft, setDraft] = useState(inFlight?.draftTranslation ?? "");
  const [approvedText, setApprovedText] = useState(inFlight?.approvedText ?? "");
  const [messageId, setMessageId] = useState(inFlight?.id ?? null);
  const [videoUrl, setVideoUrl] = useState<string | null>(inFlight?.videoUrl ?? null);
  const [jobId, setJobId] = useState<string | null>(inFlight?.jobId ?? null);
  const [stageIndex, setStageIndex] = useState(inFlight?.jobId ? 1 : 0);
  const [note, setNote] = useState("Preparing your video…");
  const [warning, setWarning] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<Receipt | null>(null);

  const [deliveryChannel, setDeliveryChannel] = useState<"email" | "whatsapp">("whatsapp");
  const [deliveryRecipient, setDeliveryRecipient] = useState("");
  const [deliverySubject, setDeliverySubject] = useState("");
  const [deliveryDraft, setDeliveryDraft] = useState(inFlight?.approvedText ?? "");
  const [deliveryId, setDeliveryId] = useState<string | null>(null);
  const [handoffUrl, setHandoffUrl] = useState<string | null>(null);
  const [deliveryOpened, setDeliveryOpened] = useState(false);
  const [deliveryConfirmed, setDeliveryConfirmed] = useState(false);
  const [deliveryBusy, setDeliveryBusy] = useState(false);
  const [deliveryError, setDeliveryError] = useState<string | null>(null);

  const [stream, setStream] = useState<MediaStream | null>(null);
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [portrait, setPortrait] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const [consentProcessing, setConsentProcessing] = useState(false);
  const [consentSharing, setConsentSharing] = useState(videoSharingConsent);
  const [consentError, setConsentError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [textValue, setTextValue] = useState("");

  const previewRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<number | null>(null);
  const blobUrlRef = useRef<string | null>(null);

  const stopClock = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const releaseCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setStream(null);
    setRecording(false);
    stopClock();
  }, [stopClock]);

  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      if (timerRef.current !== null) window.clearInterval(timerRef.current);
      if (blobUrlRef.current) URL.revokeObjectURL(blobUrlRef.current);
    };
  }, []);

  // Attach the live camera feed to the preview element.
  useEffect(() => {
    const el = previewRef.current;
    if (!el || !stream || view !== "record") return;
    el.srcObject = stream;
    const play = el.play();
    if (play && typeof play.catch === "function") play.catch(() => undefined);
  }, [stream, view]);

  async function startCamera() {
    releaseCamera();
    setCameraError(null);
    setFormError(null);
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        "This browser cannot open a camera here. You can upload a video file instead, or type your message.",
      );
      setView("record");
      return;
    }
    try {
      const media = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false, // SignRelay never requires a microphone.
      });
      streamRef.current = media;
      setStream(media);
      const settings = media.getVideoTracks()[0]?.getSettings?.();
      if (settings?.width && settings?.height && settings.height > settings.width) {
        setPortrait(true);
      } else {
        setPortrait(false);
      }
      setElapsed(0);
      setView("record");
    } catch (error) {
      const name = error instanceof DOMException ? error.name : "";
      setCameraError(
        name === "NotAllowedError"
          ? "Camera access was denied. Allow camera access in your browser, upload a video file instead, or type your message."
          : name === "NotFoundError"
            ? "No camera was found on this device. You can upload a video file instead, or type your message."
            : "The camera could not be started. You can upload a video file instead, or type your message.",
      );
      setView("record");
    }
  }

  function beginRecording() {
    if (!streamRef.current) return;
    const mime = pickMime();
    try {
      const rec = new MediaRecorder(streamRef.current, mime ? { mimeType: mime } : undefined);
      chunksRef.current = [];
      rec.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) chunksRef.current.push(event.data);
      };
      rec.onstop = () => {
        const type = mime || "video/webm";
        const blob = new Blob(chunksRef.current, { type });
        releaseCamera();
        if (blobUrlRef.current) URL.revokeObjectURL(blobUrlRef.current);
        const url = URL.createObjectURL(blob);
        blobUrlRef.current = url;
        setVideoUrl(url);
        setView("capture");
      };
      rec.start(1000);
      recorderRef.current = rec;
      setRecording(true);
      setElapsed(0);
      const startedAt = Date.now();
      timerRef.current = window.setInterval(() => {
        const seconds = Math.floor((Date.now() - startedAt) / 1000);
        setElapsed(seconds);
        if (seconds >= MAX_SECONDS && recorderRef.current?.state === "recording") {
          recorderRef.current.stop();
        }
      }, 250);
    } catch {
      setCameraError("Recording could not start in this browser. Upload a video file instead.");
      releaseCamera();
      setView("record");
    }
  }

  function stopRecording() {
    stopClock();
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
    }
  }

  function discardCapture() {
    // Leaving the recording step must always turn the camera off.
    releaseCamera();
    if (blobUrlRef.current) {
      URL.revokeObjectURL(blobUrlRef.current);
      blobUrlRef.current = null;
    }
    setVideoUrl(null);
    setConsentProcessing(false);
    setConsentError(null);
    setFormError(null);
    setView("idle");
  }

  async function discardMessage(): Promise<void> {
    if (!messageId) return;
    await fetch(`/api/messages/${messageId}/discard`, { method: "POST" }).catch(() => undefined);
    setMessageId(null);
    setJobId(null);
    setDraft("");
    setApprovedText("");
    setFailure(null);
    setWarning(null);
  }

  async function onFileChosen(file: File) {
    setFormError(null);
    const url = URL.createObjectURL(file);
    if (blobUrlRef.current) URL.revokeObjectURL(blobUrlRef.current);
    blobUrlRef.current = url;
    setVideoUrl(url);
    setElapsed(0);
    setView("capture");
  }

  async function sendForTranslation() {
    if (!consentProcessing) {
      setConsentError(
        "Please confirm that your recording may be processed by Sign-Speak's AI service.",
      );
      return;
    }
    setConsentError(null);
    setFormError(null);
    setBusy(true);
    setStageIndex(0);
    setNote("Preparing your video…");
    setWarning(null);
    setView("processing");

    try {
      if (!videoUrl) throw new Error("The recording is no longer available. Please record again.");
      const blob = await fetch(videoUrl).then((r) => r.blob());
      if (blob.size === 0) throw new Error("The recording is empty. Please record again.");
      if (blob.size > MAX_VIDEO_BYTES) {
        throw new Error("That recording is larger than 200 MB. Please record a shorter clip.");
      }
      const suffix = (blob.type || "").includes("mp4") ? "mp4" : "webm";
      const file = new File([blob], `signrelay-${Date.now()}.${suffix}`, {
        type: blob.type || "video/webm",
      });

      // 1. ask the backend for a signed direct-upload permit
      setStageIndex(1);
      setNote("Requesting a secure upload…");
      const signatureRes = await fetch(`/api/conversations/${conversationId}/video-upload`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ processingConsent: true }),
      });
      const signature = (await signatureRes.json().catch(() => ({}))) as SignatureResponse;

      let storedMessageId: string;

      if (
        signatureRes.ok &&
        signature.signature &&
        signature.messageId &&
        signature.uploadUrl &&
        signature.params
      ) {
        // 2a. browser → Cloudinary, with real byte progress
        setUploadPct(0);
        setNote("Uploading directly to Cloudinary…");
        const uploaded = await uploadDirectToCloudinary(
          signature as UploadSignature,
          file,
          setUploadPct,
        );
        if (uploaded.publicId && uploaded.publicId !== signature.publicId) {
          throw new Error("The uploaded recording did not match the upload request.");
        }
        setUploadPct(null);

        // 2b. the backend verifies the asset through Cloudinary's Admin API
        setStageIndex(2);
        setNote("Verifying the uploaded recording…");
        const finalizeRes = await fetch(
          `/api/conversations/${conversationId}/video-upload/finalize`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              messageId: signature.messageId,
              publicId: signature.publicId,
              processingConsent: true,
              videoSharingConsent: consentSharing,
              durationLabel: clock(elapsed),
            }),
          },
        );
        const finalized = (await finalizeRes.json().catch(() => ({}))) as {
          messageId?: string;
          error?: string;
        };
        if (!finalizeRes.ok || !finalized.messageId) {
          throw new Error(finalized.error ?? "The uploaded recording could not be verified.");
        }
        storedMessageId = finalized.messageId;
      } else if (signatureRes.status === 503 && signature.code === "cloudinary_not_configured") {
        // Local/S3 deployments keep the original multipart path.
        setUploadPct(0);
        setNote("Uploading securely…");
        const form = new FormData();
        form.set("file", file);
        form.set("processingConsent", "true");
        form.set("videoSharingConsent", consentSharing ? "true" : "false");
        form.set("durationLabel", clock(elapsed));
        const uploadData = await uploadWithProgress(
          `/api/conversations/${conversationId}/messages`,
          form,
          setUploadPct,
        );
        if (!uploadData.messageId) {
          throw new Error(uploadData.error ?? "The recording could not be uploaded.");
        }
        storedMessageId = uploadData.messageId;
      } else {
        throw new Error(signature.error ?? "A secure upload could not be prepared.");
      }

      setMessageId(storedMessageId);
      setUploadPct(null);

      // 3. create (or resume) the IRIS 5 job — idempotent on the server
      setStageIndex(3);
      setNote("Starting the IRIS 5 job…");
      const jobRes = await fetch("/api/translations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messageId: storedMessageId }),
      });
      const jobData = (await jobRes.json()) as { error?: string; jobId?: string };
      if (!jobRes.ok || !jobData.jobId) {
        throw new Error(jobData.error ?? "The translation job could not be started.");
      }
      setJobId(jobData.jobId);
      setStageIndex(3);
    } catch (error) {
      setUploadPct(null);
      setFailure(error instanceof Error ? error.message : "The recording could not be sent.");
      setView("failed");
    } finally {
      setBusy(false);
    }
  }

  // If the page was reloaded in the narrow window after the recording was stored
  // but before the job existed, resume by creating the job now. The endpoint is
  // idempotent, so this can never start a second job.
  const needsResume = useRef(inFlight?.status === "processing" && !inFlight?.jobId);
  useEffect(() => {
    if (!needsResume.current || view !== "processing" || jobId || !messageId) return;
    needsResume.current = false;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/translations", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ messageId }),
        });
        const data = (await res.json()) as { error?: string; jobId?: string };
        if (cancelled) return;
        if (!res.ok || !data.jobId) {
          setFailure(data.error ?? "The translation job could not be started.");
          setView("failed");
          return;
        }
        setJobId(data.jobId);
        setStageIndex(1);
      } catch {
        if (!cancelled) {
          setFailure("We could not reach the server. Check your connection and retry.");
          setView("failed");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [view, jobId, messageId]);

  // Poll the server, which advances the job one real step per request.
  useEffect(() => {
    if (view !== "processing" || !jobId) return;
    let cancelled = false;
    let timer: number | null = null;
    let attempts = 0;

    async function tick() {
      if (cancelled) return;
      attempts += 1;
      try {
        const res = await fetch(`/api/translations/${jobId}`, { cache: "no-store" });
        const data = (await res.json()) as {
          error?: string;
          stage?: string;
          terminal?: boolean;
          status?: string;
          note?: string;
          warning?: string;
          text?: string;
        };
        if (cancelled) return;

        if (!res.ok) {
          setFailure(data.error ?? "We lost contact with the server while translating.");
          setView("failed");
          return;
        }

        const order = [
          "preparing",
          "uploading",
          "checking_media",
          "submitting",
          "recognising",
          "completed",
        ];
        const idx = order.indexOf(data.stage ?? "");
        if (idx >= 0) setStageIndex(idx);
        if (data.note) setNote(data.note);
        setWarning(data.warning ?? null);

        if (data.terminal) {
          if (data.status === "completed" && data.text) {
            setDraft(data.text);
            setApprovedText((prev) => prev || data.text || "");
            setView("review");
          } else {
            setFailure(data.error ?? "IRIS 5 could not produce a translation for this video.");
            setView("failed");
          }
          return;
        }

        if (attempts > 150) {
          setFailure(
            "This is taking much longer than expected. You can retry, record again, or type your message.",
          );
          setView("failed");
          return;
        }

        timer = window.setTimeout(tick, 1400);
      } catch {
        if (cancelled) return;
        if (attempts > 12) {
          setFailure("We lost the connection while translating. Check your network and retry.");
          setView("failed");
          return;
        }
        timer = window.setTimeout(tick, 2200);
      }
    }

    tick();
    return () => {
      cancelled = true;
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [jobId, view]);

  async function retryTranslation() {
    if (!messageId) {
      // The failure happened before the message existed (signature or upload),
      // so start the whole send again with the recording still in memory.
      if (videoUrl) {
        await sendForTranslation();
        return;
      }
      setView("idle");
      return;
    }
    setBusy(true);
    setFailure(null);
    setWarning(null);
    setStageIndex(0);
    setNote("Preparing your video…");
    setView("processing");
    try {
      const res = await fetch("/api/translations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messageId }),
      });
      const data = (await res.json()) as { error?: string; jobId?: string };
      if (!res.ok || !data.jobId) throw new Error(data.error ?? "Retry failed.");
      setJobId(data.jobId);
      setStageIndex(1);
    } catch (error) {
      setFailure(error instanceof Error ? error.message : "Retry failed.");
      setView("failed");
    } finally {
      setBusy(false);
    }
  }

  async function approveAndSend() {
    if (!messageId) return;
    const finalText = approvedText.trim();
    if (!finalText) {
      setFormError("The approved message cannot be empty.");
      return;
    }
    setBusy(true);
    setFormError(null);
    try {
      const res = await fetch(`/api/messages/${messageId}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ approvedText: finalText }),
      });
      const data = (await res.json()) as {
        error?: string;
        approvedAtLabel?: string;
        sharedVideo?: boolean;
        receipt?: Receipt;
      };
      if (!res.ok) throw new Error(data.error ?? "The message could not be sent.");
      setReceipt(
        data.receipt ?? {
          messageId,
          draft: draft,
          approved: finalText,
          model: "unknown",
          approvedAtLabel: data.approvedAtLabel ?? "",
          videoShared: Boolean(data.sharedVideo),
        },
      );
      setDeliveryDraft(finalText);
      setDeliverySubject("");
      setDeliveryRecipient("");
      setDeliveryId(null);
      setHandoffUrl(null);
      setDeliveryOpened(false);
      setDeliveryConfirmed(false);
      setDeliveryError(null);
      setView("deliver");
      router.refresh();
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "The message could not be sent.");
    } finally {
      setBusy(false);
    }
  }

  async function sendText() {
    const value = textValue.trim();
    if (!value) {
      setFormError("Write a message before sending.");
      return;
    }
    setBusy(true);
    setFormError(null);
    try {
      const res = await fetch(`/api/conversations/${conversationId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: value }),
      });
      const data = (await res.json()) as { error?: string; messageId?: string };
      if (!res.ok || !data.messageId) throw new Error(data.error ?? "The message could not be sent.");
      setMessageId(data.messageId);
      setDraft(value);
      setApprovedText(value);
      setDeliveryDraft(value);
      setDeliverySubject("");
      setDeliveryRecipient("");
      setDeliveryId(null);
      setHandoffUrl(null);
      setDeliveryOpened(false);
      setDeliveryConfirmed(false);
      setDeliveryError(null);
      setTextValue("");
      setView("deliver");
      router.refresh();
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "The message could not be sent.");
    } finally {
      setBusy(false);
    }
  }

  async function cancelProcessing() {
    setBusy(true);
    setUploadPct(null);
    await discardMessage();
    setBusy(false);
    setView("idle");
    router.refresh();
  }

  async function reRecord() {
    setBusy(true);
    await discardMessage();
    if (blobUrlRef.current) {
      URL.revokeObjectURL(blobUrlRef.current);
      blobUrlRef.current = null;
    }
    setVideoUrl(null);
    setBusy(false);
    await startCamera();
  }

  async function typeInstead() {
    setBusy(true);
    await discardMessage();
    if (blobUrlRef.current) {
      URL.revokeObjectURL(blobUrlRef.current);
      blobUrlRef.current = null;
    }
    setVideoUrl(null);
    setBusy(false);
    setView("text");
    router.refresh();
  }

  const edited = draft.trim() !== approvedText.trim();

  /* ---------------------------------------------------------- render */

    async function prepareDelivery() {
    if (!messageId) return;
    const finalDraft = deliveryDraft.trim();
    if (!finalDraft) {
      setDeliveryError("The message cannot be empty.");
      return;
    }
    if (!deliveryRecipient.trim()) {
      setDeliveryError("Enter the business's contact details.");
      return;
    }
    setDeliveryBusy(true);
    setDeliveryError(null);
    try {
      const res = await fetch("/api/deliveries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messageId,
          channel: deliveryChannel,
          recipient: deliveryRecipient.trim(),
          subject: deliverySubject.trim(),
          draft: finalDraft,
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        deliveryId?: string;
        handoffUrl?: string;
        recipient?: string;
      };
      if (!res.ok || !data.deliveryId || !data.handoffUrl) {
        throw new Error(data.error ?? "Could not prepare the message.");
      }
      setDeliveryId(data.deliveryId);
      setHandoffUrl(data.handoffUrl);
      if (data.recipient) setDeliveryRecipient(data.recipient);
    } catch (err) {
      setDeliveryError(err instanceof Error ? err.message : "Could not prepare the message.");
    } finally {
      setDeliveryBusy(false);
    }
  }

  async function openExternal() {
    if (!handoffUrl || !deliveryId) return;
    window.open(handoffUrl, "_blank", "noopener,noreferrer");
    setDeliveryOpened(true);
    await fetch(`/api/deliveries/${deliveryId}/handoff`, { method: "POST" }).catch(() => undefined);
  }

  async function confirmSent(confirmed: boolean) {
    if (!deliveryId) return;
    setDeliveryBusy(true);
    try {
      await fetch(`/api/deliveries/${deliveryId}/confirm-sent`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmed }),
      });
      if (confirmed) setDeliveryConfirmed(true);
    } catch {
      /* best effort */
    } finally {
      setDeliveryBusy(false);
    }
  }

  function resetDelivery() {
    setDeliveryId(null);
    setHandoffUrl(null);
    setDeliveryOpened(false);
    setDeliveryConfirmed(false);
    setDeliveryError(null);
  }

  if (view === "deliver") {
    return (
      <section className="card overflow-hidden" aria-labelledby="deliver-title">
        <div className="border-b border-line bg-signal-soft px-5 py-4">
          <p className="eyebrow text-signal">Step 4 · Send it yourself</p>
          <h2 id="deliver-title" className="mt-2 text-[clamp(1.25rem,3vw,1.6rem)] font-semibold leading-snug text-ink">
            Choose how to send your approved message.
          </h2>
          <p className="mt-2 max-w-[62ch] text-[14.5px] leading-relaxed text-muted">
            SignRelay never sends anything for you. It prepares the message and opens your own
            Email or WhatsApp application with it prefilled — you press Send there.
          </p>
        </div>

        <div className="px-5 py-5 space-y-5">
          {/* channel picker */}
          <fieldset>
            <legend className="label">Channel</legend>
            <div className="grid gap-2.5 sm:grid-cols-2">
              {(["whatsapp", "email"] as const).map((ch) => (
                <label
                  key={ch}
                  className={`cursor-pointer rounded-[10px] border p-3.5 transition-colors ${
                    deliveryChannel === ch ? "border-signal bg-signal-soft" : "border-line bg-white hover:border-navy"
                  }`}
                >
                  <input
                    type="radio"
                    name="deliveryChannel"
                    value={ch}
                    checked={deliveryChannel === ch}
                    onChange={() => {
                      setDeliveryChannel(ch);
                      resetDelivery();
                    }}
                    className="sr-only"
                  />
                  <span className="block text-[14.5px] font-semibold text-ink">
                    {ch === "whatsapp" ? "WhatsApp" : "Email"}
                  </span>
                  <span className="mt-1 block text-[13px] leading-snug text-muted">
                    {ch === "whatsapp"
                      ? "Opens WhatsApp with the recipient and message prefilled."
                      : "Opens your email app with recipient, subject and body prefilled."}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>

          {/* recipient */}
          <div className="field">
            <label className="label" htmlFor="delivery-recipient">
              {deliveryChannel === "whatsapp" ? "Business WhatsApp number (with country code)" : "Business email address"}
            </label>
            <input
              id="delivery-recipient"
              className="input"
              type={deliveryChannel === "email" ? "email" : "tel"}
              placeholder={deliveryChannel === "whatsapp" ? "+1 555 123 4567" : "support@business.com"}
              value={deliveryRecipient}
              onChange={(e) => {
                setDeliveryRecipient(e.target.value);
                resetDelivery();
              }}
            />
            <p className="hint">
              {deliveryChannel === "whatsapp"
                ? "Include the country code. Spaces, dashes and brackets are removed automatically."
                : "The address the business uses for support."}
            </p>
          </div>

          {deliveryChannel === "email" ? (
            <div className="field">
              <label className="label" htmlFor="delivery-subject">Subject</label>
              <input
                id="delivery-subject"
                className="input"
                placeholder="Customer support request"
                value={deliverySubject}
                onChange={(e) => {
                  setDeliverySubject(e.target.value);
                  resetDelivery();
                }}
              />
            </div>
          ) : null}

          {/* draft */}
          <div className="field">
            <label className="label" htmlFor="delivery-draft">Message (you can edit this)</label>
            <textarea
              id="delivery-draft"
              className="textarea"
              rows={8}
              value={deliveryDraft}
              onChange={(e) => {
                setDeliveryDraft(e.target.value);
                resetDelivery();
              }}
            />
            <p className="hint">
              The approved translation is preserved. A short greeting and closing were added — edit
              anything you want before sending.
            </p>
          </div>

          {deliveryError ? (
            <p className="hint text-red" role="alert">
              {deliveryError}
            </p>
          ) : null}

          <div className="rounded-[10px] border border-dashed border-line bg-paper-2 px-4 py-3 text-[13.5px] text-muted">
            <p className="font-semibold text-ink">Optional: SignRelay inbox</p>
            <p className="mt-1">
              If the business uses SignRelay, you can also deliver this message to their support
              inbox instead of (or in addition to) sending it yourself.
            </p>
            <button
              type="button"
              className="btn btn-secondary btn-sm mt-3"
              disabled={deliveryBusy || !messageId}
              onClick={async () => {
                if (!messageId) return;
                setDeliveryBusy(true);
                setDeliveryError(null);
                try {
                  const res = await fetch(`/api/messages/${messageId}/deliver-inbox`, { method: "POST" });
                  const data = (await res.json()) as { error?: string };
                  if (!res.ok) throw new Error(data.error ?? "Could not deliver to inbox.");
                  router.refresh();
                } catch (err) {
                  setDeliveryError(err instanceof Error ? err.message : "Could not deliver to inbox.");
                } finally {
                  setDeliveryBusy(false);
                }
              }}
            >
              Send to SignRelay inbox
            </button>
          </div>

          {!handoffUrl ? (
            <div className="flex flex-wrap gap-3 border-t border-line pt-4">
              <button
                type="button"
                className="btn btn-primary"
                onClick={prepareDelivery}
                disabled={deliveryBusy}
              >
                {deliveryBusy ? "Preparing…" : "Prepare message"}
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => {
                  setReceipt(null);
                  setView("idle");
                }}
                disabled={deliveryBusy}
              >
                Back to conversation
              </button>
            </div>
          ) : (
            <div className="space-y-4 border-t border-line pt-4">
              <div className="rounded-[10px] border border-line bg-paper-2 px-4 py-3 text-[13.5px] text-muted">
                {deliveryOpened
                  ? "Your application opened with the message prefilled. Press Send there to actually send it. SignRelay did not send anything."
                  : "The message is ready. Click below to open your application with it prefilled."}
              </div>
              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={openExternal}
                >
                  {deliveryChannel === "whatsapp" ? "Continue to WhatsApp" : "Continue to Email"}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => confirmSent(true)}
                  disabled={deliveryBusy || !deliveryOpened}
                >
                  I sent it
                </button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => confirmSent(false)}
                  disabled={deliveryBusy}
                >
                  Not yet
                </button>
              </div>
              {deliveryConfirmed ? (
                <Notice tone="green" title="Recorded as sent by you">
                  SignRelay saved your confirmation. It did not send the message and cannot confirm
                  delivery or read status.
                </Notice>
              ) : null}
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={resetDelivery}
              >
                Change details
              </button>
            </div>
          )}
        </div>
      </section>
    );
  }

  if (view === "receipt" && receipt) {
    return (
      <section className="card overflow-hidden" aria-labelledby="receipt-title">
        <div className="flex items-center gap-2.5 border-b border-line bg-green-soft px-5 py-3.5 text-green">
          <ShieldCheck size={18} aria-hidden="true" />
          <h2 id="receipt-title" className="text-[15px] font-semibold">
            Customer-approved message
          </h2>
        </div>
        <div className="px-5 py-5">
          <p className="text-[15px] leading-relaxed text-ink">
             Reviewed and approved by you. You can now send it through your own Email or
             WhatsApp, or to a SignRelay inbox.
          </p>

          <div className="mt-5 rounded-[10px] border border-line bg-paper px-4 py-3.5">
            <p className="eyebrow text-muted">Sent to support</p>
            <p className="mt-2 text-[15.5px] leading-relaxed text-ink">{receipt.approved}</p>
          </div>

          {receipt.draft && receipt.draft.trim() !== receipt.approved.trim() ? (
            <details className="mt-3">
              <summary className="cursor-pointer text-sm font-medium text-signal">
                Show the original AI draft
              </summary>
              <p className="mono mt-2 rounded-[10px] border border-line bg-paper-2 px-4 py-3 text-[13px] leading-relaxed text-muted">
                {receipt.draft}
              </p>
            </details>
          ) : null}

          <dl className="mono mt-5 space-y-1.5 border-t border-dashed border-line-strong pt-4 text-[11.5px] text-muted">
            <div className="flex justify-between gap-4">
              <dt>Message</dt>
              <dd className="text-ink">{receipt.messageId}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt>AI draft</dt>
              <dd className="text-ink">
                {receipt.draft.trim() !== receipt.approved.trim() ? "edited by customer" : "unchanged"}
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt>Model</dt>
              <dd className="text-ink">{receipt.model}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt>Original video shared</dt>
              <dd className="text-ink">{receipt.videoShared ? "yes" : "no"}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt>Approved</dt>
              <dd className="text-ink">{receipt.approvedAtLabel}</dd>
            </div>
          </dl>

          <p className="mt-4 text-[13px] leading-relaxed text-muted">
            This receipt documents the approval. It is not a certified translation.
          </p>

          <button
            type="button"
            className="btn btn-secondary mt-5"
            onClick={() => {
              setReceipt(null);
              setView("idle");
            }}
          >
            Back to the conversation
          </button>
        </div>
      </section>
    );
  }

  if (view === "processing") {
    return (
      <section className="card overflow-hidden" aria-labelledby="processing-title">
        <div className="border-b border-line px-5 py-4">
          <p className="eyebrow text-signal">Translating your message</p>
          <h2 id="processing-title" className="mt-2 text-[19px] font-semibold text-ink">
            Working on your recording
          </h2>
        </div>

        <div className="px-5 py-5">
          {uploadPct !== null ? (
            <div className="mb-5" role="status" aria-live="polite">
              <div className="flex items-baseline justify-between gap-3">
                <span className="eyebrow text-muted">Uploading securely</span>
                <span className="mono text-[12.5px] font-medium text-signal-dark">
                  {uploadPct}%
                </span>
              </div>
              <div
                className="mt-2 h-2 overflow-hidden rounded-full bg-paper-2"
                role="progressbar"
                aria-valuenow={uploadPct}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="Recording upload progress"
              >
                <div
                  className="h-full rounded-full bg-signal transition-[width] duration-200 ease-out"
                  style={{ width: `${uploadPct}%` }}
                />
              </div>
              <p className="mt-1.5 text-[13px] text-muted">
                Uploading your recording over an encrypted connection. Nothing is sent to the business yet.
              </p>
            </div>
          ) : null}

          <ol className="space-y-0">
            {STAGES.map((label, index) => {
              const state = index < stageIndex ? "done" : index === stageIndex ? "active" : "todo";
              return (
                <li key={label} className="flex items-start gap-3.5 pb-4 last:pb-0">
                  <span className="relative flex flex-col items-center">
                    <span
                      className={`grid h-7 w-7 place-items-center rounded-full border text-[11px] ${
                        state === "done"
                          ? "border-green bg-green text-white"
                          : state === "active"
                            ? "border-signal bg-signal text-white"
                            : "border-line-strong bg-white text-muted"
                      }`}
                      aria-hidden="true"
                    >
                      {state === "done" ? (
                        <Check size={14} strokeWidth={3} />
                      ) : state === "active" ? (
                        <span className="rec-dot block h-2 w-2 rounded-full bg-white" />
                      ) : (
                        index + 1
                      )}
                    </span>
                    {index < STAGES.length - 1 ? (
                      <span
                        className={`absolute top-7 h-[calc(100%+0.5rem)] w-px ${
                          state === "done" ? "bg-green" : "bg-line"
                        }`}
                        aria-hidden="true"
                      />
                    ) : null}
                  </span>
                  <span className="pt-1">
                    <span
                      className={`block text-[15px] leading-snug ${
                        state === "todo" ? "text-muted" : "font-medium text-ink"
                      }`}
                    >
                      {label}
                    </span>
                    {state === "active" ? (
                      <span className="mono mt-1 block text-[12px] text-signal-dark">{note}</span>
                    ) : null}
                  </span>
                </li>
              );
            })}
          </ol>

          <div className="mt-4" role="status" aria-live="polite">
            {warning ? (
              <div className="mb-3">
                <Notice tone="amber">{warning}</Notice>
              </div>
            ) : null}
            <p className="text-[13.5px] leading-relaxed text-muted">
              {mode === "iris"
                ? "IRIS 5 can take up to a minute for a short clip. You can leave this page open — your progress is saved."
                : "Demo mode runs the same workflow with a sample transcript so you can see every step."}
            </p>
          </div>

          <div className="mt-5 flex flex-wrap gap-3 border-t border-line pt-5">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={cancelProcessing}
              disabled={busy}
            >
              <X size={16} aria-hidden="true" /> Cancel and choose another option
            </button>
          </div>
        </div>
      </section>
    );
  }

  if (view === "failed") {
    return (
      <section className="card overflow-hidden" aria-labelledby="failed-title">
        <div className="border-b border-line bg-red-soft px-5 py-4 text-red">
          <div className="flex items-center gap-2.5">
            <AlertTriangle size={18} aria-hidden="true" />
            <h2 id="failed-title" className="text-[17px] font-semibold">
              The translation did not finish
            </h2>
          </div>
        </div>
        <div className="px-5 py-5">
          <Notice tone="red">{failure ?? "Something went wrong while processing your video."}</Notice>
          <p className="mt-4 text-[14.5px] leading-relaxed text-muted">
            Your recording is still saved on this device. You can try the translation again, record
            the message once more, or type it instead — the agent receives the same approved English
            text either way.
          </p>
          <div className="mt-5 flex flex-wrap gap-3 border-t border-line pt-5">
            <button type="button" className="btn btn-primary" onClick={retryTranslation} disabled={busy}>
              <RotateCcw size={16} aria-hidden="true" /> Retry translation
            </button>
            <button type="button" className="btn btn-secondary" onClick={reRecord} disabled={busy}>
              <Video size={16} aria-hidden="true" /> Record again
            </button>
            <button type="button" className="btn btn-ghost" onClick={typeInstead} disabled={busy}>
              <Type size={16} aria-hidden="true" /> Type my message instead
            </button>
          </div>
        </div>
      </section>
    );
  }

  if (view === "review") {
    return (
      <section className="overflow-hidden rounded-card border border-line bg-white" aria-labelledby="review-title">
        <div className="border-b border-line px-5 py-4">
          <p className="eyebrow text-signal">Step 3 · Review and approve</p>
          <h2 id="review-title" className="mt-2 text-[clamp(1.25rem,3vw,1.6rem)] font-semibold leading-snug text-ink">
            Your message is ready for review.
          </h2>
          <p className="mt-2 max-w-[62ch] text-[14.5px] leading-relaxed text-muted">
            Please check that this English message represents what you intended to communicate before
            sending it. The draft below was produced by AI and may need correction.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className={`pill ${mode === "iris" ? "pill-teal" : "pill-amber"}`}>
              <span className="pill-dot" aria-hidden="true" />
              {mode === "iris" ? "Live IRIS 5" : "Demo mode · sample transcript"}
            </span>
            <span className="mono text-[11.5px] text-muted">
              {modeLabel} · {messageId}
            </span>
          </div>
        </div>

        <div className="grid md:grid-cols-2">
          {/* dark stage: the original recording */}
          <div className="grain bg-stage px-5 py-5">
            <div className="flex items-center justify-between gap-3">
              <p className="eyebrow text-white/55">Your recording</p>
              <span className="mono text-[11px] text-white/55">
                {inFlight?.durationLabel ?? clock(elapsed)}
              </span>
            </div>
            {videoUrl ? (
              <video
                key={videoUrl}
                className="mt-3 w-full rounded-[10px] border border-white/15 bg-black"
                controls
                preload="metadata"
                src={videoUrl}
              />
            ) : (
              <div className="mt-3 grid aspect-video place-items-center rounded-[10px] border border-white/15 bg-stage-2 text-[13px] text-white/60">
                Recording unavailable on this device.
              </div>
            )}
            <p className="mt-3 text-[13px] leading-relaxed text-white/65">
              The agent does not automatically receive this video. Sharing it is a separate choice
              you control.
            </p>
          </div>

          {/* paper: the editable text */}
          <div className="px-5 py-5">
            <div className="flex items-center justify-between gap-3">
              <label className="label mb-0" htmlFor="approved-text">
                English message the agent will read
              </label>
              <span className={`pill ${edited ? "pill-signal" : "pill-muted"}`}>
                {edited ? "Edited by you" : "Unchanged"}
              </span>
            </div>
            <textarea
              id="approved-text"
              className="textarea mt-2"
              rows={7}
              value={approvedText}
              onChange={(e) => setApprovedText(e.target.value)}
              aria-describedby="approved-hint"
            />
            <p className="hint" id="approved-hint">
              {draft ? (
                <>
                  <span className="mono">AI draft:</span> {draft}
                </>
              ) : (
                "Edit anything that does not match what you signed."
              )}
            </p>

            {formError ? (
              <p className="hint text-red" role="alert">
                {formError}
              </p>
            ) : null}

            <div className="mt-5 flex flex-wrap gap-3">
              <button
                type="button"
                className="btn btn-primary"
                onClick={approveAndSend}
                disabled={busy || !approvedText.trim()}
              >
                <Check size={17} aria-hidden="true" />
                {busy ? "Sending…" : "Approve and send"}
              </button>
              <button type="button" className="btn btn-secondary" onClick={reRecord} disabled={busy}>
                <RotateCcw size={16} aria-hidden="true" /> Re-record
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={typeInstead}
                disabled={busy}
              >
                <Type size={16} aria-hidden="true" /> Discard and type instead
              </button>
            </div>
            <p className="mt-3 text-[13px] text-muted">
              Nothing reaches the support agent until you press Approve and send.
            </p>
          </div>
        </div>
      </section>
    );
  }

  if (view === "capture") {
    return (
      <section className="card overflow-hidden" aria-labelledby="capture-title">
        <div className="border-b border-line px-5 py-4">
          <p className="eyebrow text-signal">Step 2 · Check your recording</p>
          <h2 id="capture-title" className="mt-2 text-[19px] font-semibold text-ink">
            Watch it back before sending
          </h2>
        </div>

        <div className="grid md:grid-cols-2">
          <div className="grain bg-stage px-5 py-5">
            <div className="flex items-center justify-between gap-3">
              <p className="eyebrow text-white/55">Recording</p>
              <span className="mono text-[11px] text-white/55">{clock(elapsed)}</span>
            </div>
            {videoUrl ? (
              <video
                key={videoUrl}
                className="mt-3 w-full rounded-[10px] border border-white/15 bg-black"
                controls
                autoPlay
                muted
                playsInline
                src={videoUrl}
              />
            ) : null}
          </div>

          <div className="px-5 py-5">
            <h3 className="text-[16px] font-semibold text-ink">Before you send this for translation</h3>

            <fieldset className="mt-4 space-y-4">
              <legend className="sr-only">Consent choices</legend>

              <div className="flex gap-3 rounded-[10px] border border-line bg-paper p-3.5">
                <input
                  id="consent-processing"
                  type="checkbox"
                  className="mt-1 h-5 w-5 shrink-0 accent-[#1b4fd8]"
                  checked={consentProcessing}
                  onChange={(e) => {
                    setConsentProcessing(e.target.checked);
                    setConsentError(null);
                  }}
                  aria-describedby="consent-processing-hint"
                />
                <div>
                  <label htmlFor="consent-processing" className="text-[14.5px] font-medium text-ink">
                    I understand my recording will be processed by Sign-Speak&apos;s AI service to
                    produce an English draft. <span className="text-red">Required.</span>
                  </label>
                  <p className="hint" id="consent-processing-hint">
                    {modeReason}
                  </p>
                </div>
              </div>

              <div className="flex gap-3 rounded-[10px] border border-line bg-paper p-3.5">
                <input
                  id="consent-sharing"
                  type="checkbox"
                  className="mt-1 h-5 w-5 shrink-0 accent-[#1b4fd8]"
                  checked={consentSharing}
                  onChange={(e) => setConsentSharing(e.target.checked)}
                  aria-describedby="consent-sharing-hint"
                />
                <div>
                  <label htmlFor="consent-sharing" className="text-[14.5px] font-medium text-ink">
                    Also share the original video with the support agent.
                  </label>
                  <p className="hint" id="consent-sharing-hint">
                    Optional. Without this, the agent only receives your approved English text and
                    cannot open your recording.
                  </p>
                </div>
              </div>
            </fieldset>

            {consentError ? (
              <p className="hint text-red" role="alert">
                {consentError}
              </p>
            ) : null}

            <div className="mt-5 flex flex-wrap gap-3">
              <button
                type="button"
                className="btn btn-primary"
                onClick={sendForTranslation}
                disabled={busy}
              >
                <Send size={16} aria-hidden="true" />
                {busy ? "Uploading…" : "Send for translation"}
              </button>
              <button type="button" className="btn btn-secondary" onClick={startCamera} disabled={busy}>
                <RotateCcw size={16} aria-hidden="true" /> Retake
              </button>
              <button type="button" className="btn btn-ghost" onClick={discardCapture} disabled={busy}>
                Discard
              </button>
            </div>
          </div>
        </div>
      </section>
    );
  }

  if (view === "record") {
    return (
      <section className="card overflow-hidden" aria-labelledby="record-title">
        <div className="border-b border-line px-5 py-4">
          <p className="eyebrow text-signal">Step 2 · Record your message in ASL</p>
          <h2 id="record-title" className="mt-2 text-[19px] font-semibold text-ink">
            {recording ? "Recording…" : "Camera ready"}
          </h2>
        </div>

        <div className="grid md:grid-cols-[1.25fr_1fr]">
          <div className="grain relative bg-stage px-5 py-5">
            <div className="relative overflow-hidden rounded-[10px] border border-white/15 bg-black">
              <video
                ref={previewRef}
                className="aspect-video w-full object-cover"
                playsInline
                muted
                autoPlay
                aria-label="Live camera preview"
              />
              {recording ? (
                <div className="absolute left-3 top-3 flex items-center gap-2 rounded-full bg-stage/90 px-3 py-1.5">
                  <span className="rec-dot block h-2.5 w-2.5 rounded-full bg-red" aria-hidden="true" />
                  <span className="mono text-[12px] font-medium text-white">{clock(elapsed)}</span>
                </div>
              ) : null}
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-3">
              {recording ? (
                <button type="button" className="btn" style={{ background: "#fff", color: "#0a1628" }} onClick={stopRecording}>
                  <Square size={16} aria-hidden="true" fill="currentColor" /> Stop recording
                </button>
              ) : (
                <button type="button" className="btn btn-primary" onClick={beginRecording} disabled={!stream}>
                  <Video size={17} aria-hidden="true" /> Start recording
                </button>
              )}
              <button type="button" className="btn btn-onstage" onClick={discardCapture}>
                Cancel
              </button>
            </div>

            {cameraError ? (
              <div className="mt-4 rounded-[10px] border border-white/20 bg-white/10 px-4 py-3 text-[14px] leading-relaxed text-white">
                <p className="font-semibold">{cameraError}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <label className="btn btn-onstage btn-sm cursor-pointer">
                    Upload a video file
                    <input
                      type="file"
                      accept="video/mp4,video/webm,video/quicktime"
                      className="sr-only"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) void onFileChosen(file);
                      }}
                    />
                  </label>
                  <button
                    type="button"
                    className="btn btn-onstage btn-sm"
                    onClick={() => {
                      releaseCamera();
                      setView("text");
                    }}
                  >
                    Type my message
                  </button>
                </div>
              </div>
            ) : null}
          </div>

          <div className="px-5 py-5">
            <h3 className="text-[16px] font-semibold text-ink">Recording guidance</h3>
            <ul className="mt-3 space-y-3 text-[14.5px] leading-relaxed text-muted">
              <li className="flex gap-2.5">
                <Check size={16} className="mt-1 shrink-0 text-teal" aria-hidden="true" />
                Position your camera so your face and hands remain visible.
              </li>
              <li className="flex gap-2.5">
                <Check size={16} className="mt-1 shrink-0 text-teal" aria-hidden="true" />
                Record in a well-lit environment.
              </li>
              <li className="flex gap-2.5">
                <Check size={16} className="mt-1 shrink-0 text-teal" aria-hidden="true" />
                Sign naturally at your usual conversational speed.
              </li>
              <li className="flex gap-2.5">
                <Check size={16} className="mt-1 shrink-0 text-teal" aria-hidden="true" />
                No microphone is used — SignRelay never asks for audio.
              </li>
            </ul>

            {portrait ? (
              <div className="mt-4">
                <Notice tone="amber" title="Turn your phone sideways">
                  Landscape video works best with the current IRIS 5 workflow.
                </Notice>
              </div>
            ) : null}

            <div className="mt-5 border-t border-line pt-4">
              <p className="eyebrow text-muted">Or skip the camera</p>
              <div className="mt-3 flex flex-col gap-2.5">
                <label className="btn btn-secondary cursor-pointer">
                  <Video size={16} aria-hidden="true" /> Upload a video file
                  <input
                    type="file"
                    accept="video/mp4,video/webm,video/quicktime"
                    className="sr-only"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) void onFileChosen(file);
                    }}
                  />
                </label>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => {
                    releaseCamera();
                    setView("text");
                  }}
                >
                  <Keyboard size={16} aria-hidden="true" /> Type my message instead
                </button>
              </div>
              <p className="hint">MP4, WebM or QuickTime (.mov), up to 200 MB.</p>
            </div>
          </div>
        </div>
      </section>
    );
  }

  if (view === "text") {
    return (
      <section className="card overflow-hidden" aria-labelledby="text-title">
        <div className="border-b border-line px-5 py-4">
          <p className="eyebrow text-signal">Text alternative</p>
          <h2 id="text-title" className="mt-2 text-[19px] font-semibold text-ink">
            Type your message instead
          </h2>
          <p className="mt-1.5 max-w-[62ch] text-[14.5px] leading-relaxed text-muted">
            Use this if you cannot or do not want to record a video. Your text is sent to the support
            agent exactly as you write it.
          </p>
        </div>
        <div className="px-5 py-5">
          <label className="label" htmlFor="text-message">
            Your message
          </label>
          <textarea
            id="text-message"
            className="textarea"
            rows={7}
            maxLength={4000}
            value={textValue}
            onChange={(e) => {
              setTextValue(e.target.value);
              setFormError(null);
            }}
            aria-describedby="text-message-hint"
          />
          <p className="hint" id="text-message-hint">
            {textValue.length}/4000 characters
          </p>
          {formError ? (
            <p className="hint text-red" role="alert">
              {formError}
            </p>
          ) : null}
          <div className="mt-5 flex flex-wrap gap-3">
            <button type="button" className="btn btn-primary" onClick={sendText} disabled={busy}>
              <Send size={16} aria-hidden="true" /> {busy ? "Sending…" : "Send message"}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                setFormError(null);
                setView("idle");
              }}
            >
              <ArrowLeft size={16} aria-hidden="true" /> Back
            </button>
          </div>
        </div>
      </section>
    );
  }

  // ------------------------------------------------------------ idle
  return (
    <section className="card p-5 sm:p-6" aria-labelledby="composer-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="eyebrow text-signal">New message</p>
          <h2 id="composer-title" className="mt-2 text-[19px] font-semibold text-ink">
            How would you like to reply?
          </h2>
        </div>
        <span className={`pill ${mode === "iris" ? "pill-teal" : "pill-amber"}`}>
          <span className="pill-dot" aria-hidden="true" />
          {mode === "iris" ? "Live IRIS 5" : "Demo mode"}
        </span>
      </div>

      {formError ? (
        <p className="hint mt-4 text-red" role="alert">
          {formError}
        </p>
      ) : null}

      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <button
          type="button"
          className="card-flat flex flex-col items-start gap-3 p-5 text-left transition-colors hover:border-signal"
          onClick={startCamera}
        >
          <span className="grid h-11 w-11 place-items-center rounded-[10px] bg-signal-soft text-signal-dark">
            <Video size={21} aria-hidden="true" />
          </span>
          <span className="text-[16.5px] font-semibold text-ink">Record an ASL video</span>
          <span className="text-[14px] leading-relaxed text-muted">
            Open your camera, sign your message, then review the English draft before it is sent.
          </span>
        </button>

        <button
          type="button"
          className="card-flat flex flex-col items-start gap-3 p-5 text-left transition-colors hover:border-signal"
          onClick={() => setView("text")}
        >
          <span className="grid h-11 w-11 place-items-center rounded-[10px] bg-paper-2 text-navy">
            <Type size={21} aria-hidden="true" />
          </span>
          <span className="text-[16.5px] font-semibold text-ink">Type a message</span>
          <span className="text-[14px] leading-relaxed text-muted">
            The text alternative — your words go to the agent exactly as written, with no
            translation step.
          </span>
        </button>
      </div>

      <p className="mt-5 border-t border-line pt-4 text-[13.5px] leading-relaxed text-muted">
        Recording requires camera access. Nothing is uploaded until you choose to send it for
        translation, and nothing reaches the business until you approve the English text.
      </p>
    </section>
  );
}
