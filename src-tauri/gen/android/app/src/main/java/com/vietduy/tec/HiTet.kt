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
    private fun confident(frame:JSONObject,text:String):Boolean{
        val words=frame.optJSONArray("result")?:return false
        if(words.length()!=text.count{it==' '}+1)return false
        val threshold=if(words.length()==1)0.96 else 0.80
        return (0 until words.length()).all{words.getJSONObject(it).optDouble("conf",0.0)>=threshold}
    }

    // Recheck only uncertain two-word greetings using the original v4 vocabulary.
    // No second microphone or ongoing second decoder.
    private fun confirmGreeting(model:Model,samples:ShortArray,size:Int):Boolean{
        val check=Recognizer(model,16000f,"""["hai tét","hi tét","[unk]"]""")
        try{
            check.setWords(true)
            val chunk=ShortArray(800)
            var ended=false
            for(offset in 0 until size step chunk.size){
                val n=minOf(chunk.size,size-offset)
                samples.copyInto(chunk,0,offset,offset+n)
                if(check.acceptWaveForm(chunk,n)){ended=true;break}
            }
            val frame=JSONObject(if(ended)check.result else check.finalResult)
            val text=frame.optString("text")
            return text in listOf("hai tét","hi tét") && confident(frame,text)
        }finally{check.close()}
    }
    @Synchronized fun start(token:Any,context:Context,done:(String?)->Unit){
        owner?.let{stop(it)}
        owner=token
        worker.execute{
            if(owner!==token)return@execute
            val match=runCatching{
                val phrases=mapOf(
                    "hai tét" to "Hi Tét", "hi tét" to "Hi Tét", "hai téc" to "Hi Téc", "hi téc" to "Hi Téc",
                    "tét" to "Tét", "téc" to "Téc", "tec" to "TEC",
                    "tê a xê" to "T-A-C", "tê a cờ" to "T-A-C", "ti a xi" to "T-A-C",
                    "tê e xê" to "T-E-C", "tê ê xê" to "T-E-C", "tê e cờ" to "T-E-C",
                    "ti i xi" to "T-E-C", "ti i si" to "T-E-C"
                )
                // Give the decoder alternatives for common near misses.
                val grammar=org.json.JSONArray(phrases.keys+listOf("tết","tiệc","hai tết","[unk]"))
                val loaded=load(context)
                val recognizer=Recognizer(loaded,16000f,grammar.toString())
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
                    val utterance=ShortArray(3*16000)
                    var size=0
                    fun feed(frame:ShortArray,n:Int):Boolean{
                        if(size+n<=utterance.size)frame.copyInto(utterance,size,0,n)
                        size=minOf(size+n,utterance.size+1)
                        return recognizer.acceptWaveForm(frame,n)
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
                        if(audible)tail=26
                        if(tail==0){
                            if(recent.size==5)recent.removeFirst()
                            recent.addLast(data.copyOf(count))
                            continue
                        }
                        while(recent.isNotEmpty()){
                            val frame=recent.removeFirst()
                            feed(frame,frame.size)
                        }
                        tail--
                        val ended=feed(data,count)
                        if(!ended && tail!=0)continue
                        // Flush pending words instead of dropping a short phrase at the silence boundary.
                        val frame=JSONObject(if(ended)recognizer.result else recognizer.finalResult)
                        if(!ended)recognizer.reset()
                        val length=size
                        size=0
                        val text=frame.optString("text")
                        val phrase=phrases[text]
                        if(phrase!=null && confident(frame,text))return@runCatching phrase
                        val parts=text.split(' ')
                        if(parts.size in 2..3 && parts.any{it=="hi" || it=="hai"} &&
                            length<=utterance.size && owner===token && confirmGreeting(loaded,utterance,length))
                            return@runCatching phrase?:"Hi Tét"
                    }
                    null
                } finally {recognizer.close()}
            }.getOrNull()
            main.post{if(owner===token){stop(token);done(match)}}
        }
    }
}
