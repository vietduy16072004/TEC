package com.vietduy.tec

import android.content.Context
import android.media.*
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
    @Synchronized fun stop(token:Any){
        if(owner!==token)return
        owner=null
        audio?.let{runCatching{it.stop()};it.release()}
        audio=null
        worker.execute{if(owner==null){model?.close();model=null}}
    }
    @Synchronized fun start(token:Any,context:Context,done:(Boolean)->Unit){
        owner?.let{stop(it)}
        owner=token
        worker.execute{
            if(owner!==token)return@execute
            val match=runCatching{
                // Vietnamese spelling of the English greeting, followed by Tét.
                val recognizer=Recognizer(load(context),16000f,"""["hai tét","hi tét","[unk]"]""")
                try {
                    recognizer.setWords(true)
                    val mic=synchronized(this){
                        if(owner!==token)return@execute
                        AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION,16000,AudioFormat.CHANNEL_IN_MONO,AudioFormat.ENCODING_PCM_16BIT,
                            maxOf(8192,AudioRecord.getMinBufferSize(16000,AudioFormat.CHANNEL_IN_MONO,AudioFormat.ENCODING_PCM_16BIT))).also{audio=it;it.startRecording()}
                    }
                    // 50 ms frames. Preserve the start of "Hi" while skipping recognition in silence.
                    val data=ShortArray(800)
                    val recent=java.util.ArrayDeque<ShortArray>()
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
                        if(audible)tail=26
                        if(tail==0){
                            if(recent.size==5)recent.removeFirst()
                            recent.addLast(data.copyOf(count))
                            continue
                        }
                        while(recent.isNotEmpty()){
                            val frame=recent.removeFirst()
                            recognizer.acceptWaveForm(frame,frame.size)
                        }
                        tail--
                        if(!recognizer.acceptWaveForm(data,count)){
                            if(tail==0)recognizer.reset()
                            continue
                        }
                        val frame=JSONObject(recognizer.result)
                        if(frame.optString("text") !in listOf("hai tét","hi tét"))continue
                        val words=frame.optJSONArray("result")?:continue
                        if(words.length()==2 && (0..1).all{words.getJSONObject(it).optDouble("conf",0.0)>=0.80})return@runCatching true
                    }
                    false
                } finally {recognizer.close()}
            }.getOrDefault(false)
            main.post{if(owner===token){stop(token);done(match)}}
        }
    }
}
