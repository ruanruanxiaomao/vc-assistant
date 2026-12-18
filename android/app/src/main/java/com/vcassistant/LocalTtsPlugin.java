package com.vcassistant;

import android.util.Base64;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.k2fsa.sherpa.onnx.GeneratedAudio;
import com.k2fsa.sherpa.onnx.OfflineModelConfig;
import com.k2fsa.sherpa.onnx.OfflineRecognizer;
import com.k2fsa.sherpa.onnx.OfflineRecognizerConfig;
import com.k2fsa.sherpa.onnx.OfflineSenseVoiceModelConfig;
import com.k2fsa.sherpa.onnx.OfflineStream;
import com.k2fsa.sherpa.onnx.OfflineTts;
import com.k2fsa.sherpa.onnx.OfflineTtsConfig;
import com.k2fsa.sherpa.onnx.OfflineTtsModelConfig;
import com.k2fsa.sherpa.onnx.OfflineTtsVitsModelConfig;
import com.k2fsa.sherpa.onnx.OnlineModelConfig;
import com.k2fsa.sherpa.onnx.OnlineRecognizer;
import com.k2fsa.sherpa.onnx.OnlineRecognizerConfig;
import com.k2fsa.sherpa.onnx.OnlineStream;
import com.k2fsa.sherpa.onnx.OnlineTransducerModelConfig;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "LocalTts")
public class LocalTtsPlugin extends Plugin {
    private static final String HFC_FEMALE = "en_US-hfc_female";
    private static final String HFC_MALE = "en_US-hfc_male";
    private static final String JOE = "en_US-joe";

    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final ExecutorService asrExecutor = Executors.newSingleThreadExecutor();
    private final Map<String, OfflineTts> engines = new HashMap<>();
    private OfflineRecognizer recognizer;
    private OnlineRecognizer onlineRecognizer;
    private OnlineStream onlineStream;

    private synchronized OfflineRecognizer getRecognizer() {
        if (recognizer == null) {
            OfflineSenseVoiceModelConfig senseVoice = new OfflineSenseVoiceModelConfig();
            senseVoice.setModel("sensevoice/model.int8.onnx");
            senseVoice.setLanguage("auto");
            senseVoice.setUseInverseTextNormalization(true);

            OfflineModelConfig model = new OfflineModelConfig();
            model.setSenseVoice(senseVoice);
            model.setTokens("sensevoice/tokens.txt");
            model.setModelType("sense_voice");
            model.setNumThreads(4);
            model.setDebug(false);
            model.setProvider("cpu");

            OfflineRecognizerConfig config = new OfflineRecognizerConfig();
            config.setModelConfig(model);
            config.setDecodingMethod("greedy_search");
            recognizer = new OfflineRecognizer(getContext().getAssets(), config);
        }
        return recognizer;
    }

    private OfflineTts createPiper(String modelPath, String tokensPath) {
        OfflineTtsVitsModelConfig vits = new OfflineTtsVitsModelConfig();
        vits.setModel(modelPath);
        vits.setTokens(tokensPath);
        vits.setLexicon("piper/lexicon-en-us.txt");

        OfflineTtsModelConfig model = new OfflineTtsModelConfig();
        model.setVits(vits);
        model.setNumThreads(4);
        model.setDebug(false);
        model.setProvider("cpu");

        OfflineTtsConfig config = new OfflineTtsConfig();
        config.setModel(model);
        config.setMaxNumSentences(1);
        config.setSilenceScale(0.2f);
        return new OfflineTts(getContext().getAssets(), config);
    }

    private String engineKey(String voice) {
        if (HFC_MALE.equals(voice) || "hfc_male".equals(voice) || "en_male_hfc".equals(voice)) {
            return HFC_MALE;
        }
        if (JOE.equals(voice) || "joe".equals(voice) || "en_male_joe".equals(voice)) {
            return JOE;
        }
        return HFC_FEMALE;
    }

    private synchronized OfflineTts getTts(String key) {
        OfflineTts engine = engines.get(key);
        if (engine != null) {
            return engine;
        }
        if (HFC_MALE.equals(key)) {
            engine = createPiper("piper/hfc_male.onnx", "piper/hfc_male.tokens.txt");
        } else if (JOE.equals(key)) {
            engine = createPiper("piper/joe.onnx", "piper/joe.tokens.txt");
        } else {
            engine = createPiper("piper/hfc_female.onnx", "piper/hfc_female.tokens.txt");
        }
        engines.put(key, engine);
        return engine;
    }

    @PluginMethod
    public void getVoices(PluginCall call) {
        JSObject result = new JSObject();
        result.put("engine", "piper-vits-en");
        result.put("sampleRate", 22050);
        result.put("voices", "en_US-hfc_female,en_US-hfc_male,en_US-joe");
        call.resolve(result);
    }

    @PluginMethod
    public void speak(PluginCall call) {
        String text = call.getString("text", "");
        String voice = call.getString("voice", "en_US-hfc_female");
        if (text.trim().isEmpty()) {
            call.reject("text is empty");
            return;
        }
        String key = engineKey(voice);
        Double requested = call.getDouble("speed", Double.valueOf(0.0));
        float requestedSpeed = requested == null ? 0f : requested.floatValue();
        // sherpa-onnx: speed > 1 更快，1.0 为正常语速。旧代码额外乘 0.45，
        // 导致界面上“最快”也只有约 0.6 倍速，声音被拉长后容易听不清。
        float speed = requestedSpeed > 0f ? requestedSpeed : 1.0f;
        speed = Math.max(0.5f, Math.min(2.0f, speed));
        float finalSpeed = speed;
        executor.execute(() -> {
            try {
                GeneratedAudio audio = getTts(key).generate(text, 0, finalSpeed);
                float[] samples = audio.getSamples();
                ByteBuffer buffer = ByteBuffer.allocate(samples.length * 2).order(ByteOrder.LITTLE_ENDIAN);
                for (float sample : samples) {
                    float clamped = Math.max(-1.0f, Math.min(1.0f, sample));
                    buffer.putShort((short) Math.round(clamped * 32767.0f));
                }
                JSObject result = new JSObject();
                result.put("audio", Base64.encodeToString(buffer.array(), Base64.NO_WRAP));
                result.put("sampleRate", audio.getSampleRate());
                result.put("format", "pcm");
                call.resolve(result);
            } catch (Throwable error) {
                call.reject(error.getMessage() == null ? "Local TTS failed" : error.getMessage());
            }
        });
    }

    /** 从 16kHz、16-bit 单声道 WAV 中读取 PCM，也兼容裸 PCM。 */
    private float[] wavToSamples(byte[] wav) {
        int offset = 0;
        int length = wav.length;
        if (wav.length >= 44 && wav[0] == 'R' && wav[1] == 'I' && wav[2] == 'F' && wav[3] == 'F') {
            int pos = 12;
            while (pos + 8 <= wav.length) {
                String id = new String(wav, pos, 4, StandardCharsets.US_ASCII);
                int size = (wav[pos + 4] & 0xff)
                    | ((wav[pos + 5] & 0xff) << 8)
                    | ((wav[pos + 6] & 0xff) << 16)
                    | ((wav[pos + 7] & 0xff) << 24);
                if ("data".equals(id)) {
                    offset = pos + 8;
                    length = Math.min(size, wav.length - offset);
                    break;
                }
                pos += 8 + size + (size & 1);
            }
        }
        int count = length / 2;
        float[] samples = new float[count];
        for (int i = 0; i < count; i++) {
            int lo = wav[offset + i * 2] & 0xff;
            int hi = wav[offset + i * 2 + 1];
            samples[i] = (short) ((hi << 8) | lo) / 32768.0f;
        }
        return samples;
    }

    private synchronized OnlineRecognizer getOnlineRecognizer() {
        if (onlineRecognizer == null) {
            OnlineTransducerModelConfig transducer = new OnlineTransducerModelConfig();
            transducer.setEncoder("streaming/encoder.int8.onnx");
            transducer.setDecoder("streaming/decoder.int8.onnx");
            transducer.setJoiner("streaming/joiner.int8.onnx");

            OnlineModelConfig model = new OnlineModelConfig();
            model.setTransducer(transducer);
            model.setTokens("streaming/tokens.txt");
            model.setModelType("transducer");
            model.setNumThreads(4);
            model.setProvider("cpu");

            OnlineRecognizerConfig config = new OnlineRecognizerConfig();
            config.setModelConfig(model);
            config.setEnableEndpoint(true);
            config.setDecodingMethod("greedy_search");

            onlineRecognizer = new OnlineRecognizer(getContext().getAssets(), config);
        }
        return onlineRecognizer;
    }

    private void releaseOnlineStream() {
        if (onlineStream != null) {
            onlineStream.release();
            onlineStream = null;
        }
    }

    @PluginMethod
    public void startStreaming(PluginCall call) {
        asrExecutor.execute(() -> {
            try {
                releaseOnlineStream();
                onlineStream = getOnlineRecognizer().createStream("");
                call.resolve(new JSObject());
            } catch (Throwable error) {
                call.reject(error.getMessage() == null ? "streaming ASR start failed" : error.getMessage());
            }
        });
    }

    @PluginMethod
    public void acceptWaveform(PluginCall call) {
        String audio = call.getString("audio", "");
        asrExecutor.execute(() -> {
            try {
                if (onlineStream == null) {
                    call.reject("streaming ASR not started");
                    return;
                }
                byte[] bytes = Base64.decode(audio, Base64.DEFAULT);
                float[] samples = new float[bytes.length / 2];
                ByteBuffer buffer = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN);
                for (int i = 0; i < samples.length; i++) {
                    samples[i] = buffer.getShort(i * 2) / 32768.0f;
                }
                OnlineRecognizer engine = getOnlineRecognizer();
                onlineStream.acceptWaveform(samples, 16000);
                String text = "";
                int guard = 0;
                while (engine.isReady(onlineStream) && guard++ < 100) {
                    engine.decode(onlineStream);
                }
                text = engine.getResult(onlineStream).getText();
                boolean endpoint = engine.isEndpoint(onlineStream);
                JSObject result = new JSObject();
                result.put("text", text);
                result.put("endpoint", endpoint);
                call.resolve(result);
            } catch (Throwable error) {
                call.reject(error.getMessage() == null ? "streaming ASR accept failed" : error.getMessage());
            }
        });
    }

    @PluginMethod
    public void finishStreaming(PluginCall call) {
        asrExecutor.execute(() -> {
            try {
                String text = "";
                if (onlineStream != null) {
                    OnlineRecognizer engine = getOnlineRecognizer();
                    onlineStream.inputFinished();
                    int guard = 0;
                    while (engine.isReady(onlineStream) && guard++ < 200) {
                        engine.decode(onlineStream);
                    }
                    text = engine.getResult(onlineStream).getText();
                    releaseOnlineStream();
                }
                JSObject result = new JSObject();
                result.put("text", text);
                call.resolve(result);
            } catch (Throwable error) {
                call.reject(error.getMessage() == null ? "streaming ASR finish failed" : error.getMessage());
            }
        });
    }

    @PluginMethod
    public void cancelStreaming(PluginCall call) {
        asrExecutor.execute(() -> {
            releaseOnlineStream();
            call.resolve(new JSObject());
        });
    }

    @PluginMethod
    public void transcribe(PluginCall call) {
        String audio = call.getString("audio", "");
        if (audio.trim().isEmpty()) {
            call.reject("audio is empty");
            return;
        }
        asrExecutor.execute(() -> {
            OfflineStream stream = null;
            try {
                byte[] bytes = Base64.decode(audio, Base64.DEFAULT);
                float[] samples = wavToSamples(bytes);
                OfflineRecognizer engine = getRecognizer();
                stream = engine.createStream();
                stream.acceptWaveform(samples, 16000);
                engine.decode(stream);
                JSObject result = new JSObject();
                result.put("text", engine.getResult(stream).getText());
                call.resolve(result);
            } catch (Throwable error) {
                call.reject(error.getMessage() == null ? "Local ASR failed" : error.getMessage());
            } finally {
                if (stream != null) {
                    stream.release();
                }
            }
        });
    }

    @Override
    protected void handleOnDestroy() {
        synchronized (this) {
            for (OfflineTts engine : engines.values()) {
                engine.release();
            }
            engines.clear();
            if (recognizer != null) {
                recognizer.release();
                recognizer = null;
            }
            releaseOnlineStream();
            if (onlineRecognizer != null) {
                onlineRecognizer.release();
                onlineRecognizer = null;
            }
        }
        executor.shutdownNow();
        asrExecutor.shutdownNow();
        super.handleOnDestroy();
    }
}
