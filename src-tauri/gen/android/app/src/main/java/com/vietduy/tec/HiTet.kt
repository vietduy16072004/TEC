package com.vietduy.tec

import android.content.Context
import android.media.*
import android.media.audiofx.AcousticEchoCanceler
import android.os.*
import org.json.JSONObject
import org.vosk.Model
import org.vosk.Recognizer
import java.io.File

// One audio owner for both the test and background detection. No SpeechRecognizer restart tones.
internal object HiTet {
    private val worker=java.util.concurrent.Executors.newSingleThreadExecutor()
    private val main=Handler(Looper.getMainLooper())
    @Volatile private var owner:Any?=null
    private var audio:AudioRecord?=null
    private var echo:AcousticEchoCanceler?=null
    @Volatile private var lastSound=0L
    @Synchronized fun state(key:Any):String{
        val mic=audio
        if(owner!==key || mic==null)return "loading"
        if(Build.VERSION.SDK_INT>=29 && runCatching{mic.activeRecordingConfiguration?.isClientSilenced}.getOrNull()==true)return "silenced"
        return if(lastSound!=0L && SystemClock.elapsedRealtime()-lastSound<3000)"sound" else "listening"
    }
    private var model:Model?=null
    private const val name="vosk-model-small-vn-0.4"
    private fun load(context:Context):Model {
        model?.let{return it}
        val dir=File(context.noBackupFilesDir,name)
        fun extract(path:String){
            val files=context.assets.list(path)!!
            if(files.isEmpty()){
                val file=File(context.noBackupFilesDir,path)
                file.parentFile!!.mkdirs()
                context.assets.open(path).use{input->file.outputStream().use{input.copyTo(it)}}
            }else files.forEach{extract("$path/$it")}
        }
        val ready=File(dir,"ready")
        if(!ready.exists()){extract(name);ready.createNewFile()}
        return Model(dir.path).also{model=it}
    }
    private val unload=Runnable {
        worker.execute{if(owner==null){model?.close();model=null}}
    }
    @Synchronized fun stop(token:Any){
        if(owner!==token)return
        owner=null
        runCatching{echo?.release()};echo=null
        audio?.let{runCatching{it.stop()};it.release()}
        audio=null
        // Release capture immediately but reuse the model for short assistant sessions.
        main.removeCallbacks(unload)
        main.postDelayed(unload,30000)
    }
    // Each decoder sees the same audio. An empty result in one never vetoes the other.
    private class Detector(model:Model,grammar:String,private val names:Map<String,String>):AutoCloseable{
        private val decoder=Recognizer(model,16000f,grammar).apply{setWords(true)}
        fun feed(data:ShortArray,n:Int,flush:Boolean):String?{
            val ended=decoder.acceptWaveForm(data,n)
            if(!ended && !flush)return null
            val frame=JSONObject(if(ended)decoder.result else decoder.finalResult)
            if(!ended)decoder.reset()
            val text=frame.optString("text")
            val name=names[text]?:return null
            val words=frame.optJSONArray("result")?:return null
            if(words.length()!=text.count{it==' '}+1)return null
            val limit=if(words.length()==1)0.96 else 0.80
            return name.takeIf{(0 until words.length()).all{words.getJSONObject(it).optDouble("conf",0.0)>=limit}}
        }
        override fun close()=decoder.close()
    }
    @Synchronized fun start(token:Any,context:Context,done:(String?)->Unit){
        owner?.let{stop(it)}
        main.removeCallbacks(unload)
        lastSound=0L
        owner=token
        worker.execute{
            if(owner!==token)return@execute
            val match=runCatching{
                val phrases=mapOf(
                    "hai tét" to "Hi Tét", "hi tét" to "Hi Tét", "hai téc" to "Hi Téc", "hi téc" to "Hi Téc",
                    "hi tec" to "Hi TEC", "hai tec" to "Hi TEC",
                    "tét" to "Tét", "téc" to "Téc", "tec" to "TEC",
                    "tê a xê" to "T-A-C", "tê a cờ" to "T-A-C", "ti a xi" to "T-A-C",
                    "tê e xê" to "T-E-C", "tê ê xê" to "T-E-C", "tê e cờ" to "T-E-C",
                    "ti i xi" to "T-E-C", "ti i si" to "T-E-C"
                )
                // Give the decoder alternatives for common near misses.
                val grammar=org.json.JSONArray(phrases.keys+listOf("tết","tiệc","hai tết","[unk]"))
                val loaded=load(context)
                val greeting=mapOf("hai tét" to "Hi Tét","hi tét" to "Hi Tét")
                Detector(loaded,"""["tét","[unk]"]""",mapOf("tét" to "TEC")).use{short->
                    Detector(loaded,"""["hai tét","hi tét","[unk]"]""",greeting).use{primary->
                        Detector(loaded,grammar.toString(),phrases).use{extended->
                            val sound=context.getSystemService(AudioManager::class.java)
                            val mic=synchronized(this){
                                if(owner!==token)return@execute
                                AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION,16000,AudioFormat.CHANNEL_IN_MONO,AudioFormat.ENCODING_PCM_16BIT,
                                    maxOf(32000,AudioRecord.getMinBufferSize(16000,AudioFormat.CHANNEL_IN_MONO,AudioFormat.ENCODING_PCM_16BIT))).also{mic->
                                        audio=mic
                                        echo=runCatching{AcousticEchoCanceler.create(mic.audioSessionId)?.apply{enabled=true}}.getOrNull()
                                        mic.startRecording()
                                        check(mic.recordingState==AudioRecord.RECORDSTATE_RECORDING)
                                    }
                            }
                            // 50 ms frames. Preserve the start of "Hi" while skipping recognition in silence.
                            val data=ShortArray(800)
                            val recent=java.util.ArrayDeque<ShortArray>()
                            // Keep the full vocabulary decoder on its original endpoint.
                            // Only accept a one-syllable fallback for a brief, isolated sound.
                            var span=0
                            var voicedSpan=0
                            var media=false
                            fun decode(frame:ShortArray,n:Int,flush:Boolean,early:Boolean=false):String?{
                                val quick=short.feed(frame,n,early || flush)
                                val greeting=primary.feed(frame,n,early || flush)
                                val full=extended.feed(frame,n,flush)
                                val name=greeting ?: full ?: quick?.takeIf{early && voicedSpan in 1..5} ?: return null
                                return name.takeIf{it.startsWith("Hi ") || (!media && !sound.isMusicActive)}
                            }
                            var noise=45.0
                            var tail=0
                            while(owner===token){
                                val count=mic.read(data,0,data.size)
                                check(count>0)
                                var power=0.0
                                for(i in 0 until count)power+=data[i].toDouble()*data[i]
                                val rms=kotlin.math.sqrt(power/count)
                                val audible=rms>maxOf(60.0,noise*2.3)
                                if(!audible)noise=noise*.95+rms*.05
                                else noise=minOf(650.0,noise*.996+rms*.004)
                                if(audible){
                                    if(tail==0){
                                        span=0
                                        media=sound.isMusicActive
                                    }
                                    lastSound=SystemClock.elapsedRealtime()
                                    tail=26
                                }
                                if(tail==0){
                                    if(recent.size==5)recent.removeFirst()
                                    recent.addLast(data.copyOf(count))
                                    continue
                                }
                                span++
                                if(audible)voicedSpan=span
                                while(recent.isNotEmpty()){
                                    val frame=recent.removeFirst()
                                    decode(frame,frame.size,false)?.let{return@runCatching it}
                                }
                                tail--
                                val early=tail==19 // Six quiet frames after the last voiced frame.
                                decode(data,count,tail==0,early)?.let{return@runCatching it}
                            }
                            null
                        }
                    }
                }
            }.getOrNull()
            val last=lastSound
            main.post{
                if(owner===token){
                    stop(token)
                    if(match!=null && BuildConfig.DEBUG)android.util.Log.d("TecWake","Wake matched ${SystemClock.elapsedRealtime()-last} ms after last audible frame")
                    done(match)
                }
            }
        }
    }
}
