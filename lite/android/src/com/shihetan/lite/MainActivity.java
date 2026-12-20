package com.shihetan.lite;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.media.MediaRecorder;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.AtomicFile;
import android.util.Base64;
import android.view.WindowInsets;
import android.webkit.ConsoleMessage;
import android.webkit.JavascriptInterface;
import android.webkit.ServiceWorkerClient;
import android.webkit.ServiceWorkerController;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.LinearLayout;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

public final class MainActivity extends Activity {
  private static final String HOST="appassets.androidplatform.net";
  private static final int PICK_IMPORT=101, PICK_EXPORT=102, REQ_AUDIO=103;
  private static final int MAX_PICTURE=512*1024;
  private static final int MAX_AUDIO_BYTES=20*1024*1024;
  private static final int MAX_POSTER_BYTES=18*1024*1024;
  private static final int MAX_FONT_BYTES=32*1024*1024;
  private WebView web;
  private ValueCallback<Uri[]> importCallback;
  private String exportId,exportContent,exportMime;
  private final Object workspaceLock=new Object();
  private final Object audioLock=new Object();
  private MediaRecorder recorder;
  private File recordingFile;
  private long recordingStartedAt=0L;

  @SuppressLint("SetJavaScriptEnabled")
  @Override public void onCreate(Bundle state) {
    super.onCreate(state);
    LinearLayout root=new LinearLayout(this);root.setOrientation(LinearLayout.VERTICAL);root.setBackgroundColor(Color.rgb(234,242,245));
    web=new WebView(this);root.addView(web,new LinearLayout.LayoutParams(-1,-1));setContentView(root);
    if(Build.VERSION.SDK_INT>=30){getWindow().setDecorFitsSystemWindows(false);root.setOnApplyWindowInsetsListener((view,insets)->{android.graphics.Insets bars=insets.getInsets(WindowInsets.Type.systemBars()),ime=insets.getInsets(WindowInsets.Type.ime());view.setPadding(bars.left,bars.top,bars.right,Math.max(bars.bottom,ime.bottom));return WindowInsets.CONSUMED;});}
    WebSettings settings=web.getSettings();settings.setJavaScriptEnabled(true);settings.setDomStorageEnabled(true);settings.setAllowFileAccess(false);settings.setAllowContentAccess(true);settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);settings.setCacheMode(WebSettings.LOAD_NO_CACHE);settings.setMediaPlaybackRequiresUserGesture(true);settings.setSupportMultipleWindows(false);
    web.setBackgroundColor(Color.rgb(234,242,245));web.addJavascriptInterface(new Bridge(),"ShiheTan");
    web.setWebViewClient(new WebViewClient(){
      @Override public WebResourceResponse shouldInterceptRequest(WebView view,WebResourceRequest request){return assetResponse(request);}
      @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest request){Uri uri=request.getUrl();if(isLocal(uri))return false;if(request.hasGesture()&&("https".equals(uri.getScheme())||"http".equals(uri.getScheme())))try{startActivity(new Intent(Intent.ACTION_VIEW,uri));}catch(Exception ignored){}return true;}
    });
    ServiceWorkerController.getInstance().setServiceWorkerClient(new ServiceWorkerClient(){@Override public WebResourceResponse shouldInterceptRequest(WebResourceRequest request){return assetResponse(request);}});
    web.setWebChromeClient(new WebChromeClient(){
      @Override public boolean onShowFileChooser(WebView view,ValueCallback<Uri[]> callback,FileChooserParams params){
        if(importCallback!=null)importCallback.onReceiveValue(null);
        importCallback=callback;
        boolean image=false,font=false,audio=false;
        for(String accept:params.getAcceptTypes()){
          if(accept.startsWith("image/"))image=true;
          if(accept.startsWith("audio/"))audio=true;
          if(accept.startsWith("font/")||accept.equals(".ttf")||accept.equals(".otf")||
             accept.equals("application/font-sfnt")||accept.equals("application/x-font-ttf")||
             accept.equals("application/x-font-otf"))font=true;
        }
        Intent intent=new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType(image?"image/*":audio?"audio/*":"*/*");
        if(!image&&!font&&!audio)intent.putExtra(Intent.EXTRA_MIME_TYPES,new String[]{"application/json","text/plain","text/markdown","application/octet-stream"});
        try{startActivityForResult(intent,PICK_IMPORT);}catch(Exception error){importCallback.onReceiveValue(null);importCallback=null;}
        return true;
      }
      @Override public boolean onConsoleMessage(ConsoleMessage message){android.util.Log.println(message.messageLevel()==ConsoleMessage.MessageLevel.ERROR?android.util.Log.ERROR:android.util.Log.DEBUG,"ShiheTan",message.message());return true;}
    });
    web.loadUrl("https://"+HOST+"/index.html");
  }
  private boolean isLocal(Uri uri){return "https".equals(uri.getScheme())&&HOST.equals(uri.getHost())&&uri.getPort()==-1;}
  private WebResourceResponse assetResponse(WebResourceRequest request){
    try{
      Uri uri=request.getUrl();
      if(!isLocal(uri))return errorResponse(403,"Blocked");String path=uri.getPath();if(path==null||path.equals("/"))path="/index.html";
      if(path.contains("..")||path.contains("\\")||path.indexOf(0)>=0)return errorResponse(403,"Blocked");
      if(path.startsWith("/pictures/")){
        File image=pictureFile(path.substring("/pictures/".length()));
        HashMap<String,String> headers=new HashMap<>();
        headers.put("Cache-Control","private, max-age=31536000, immutable");
        headers.put("X-Content-Type-Options","nosniff");
        return new WebResourceResponse("image/jpeg",null,200,"OK",headers,new FileInputStream(image));
      }
      if(path.startsWith("/user-fonts/")){
        String filename=path.substring("/user-fonts/".length());
        if(!filename.matches("[a-f0-9]{64}\\.(ttf|otf)"))return errorResponse(403,"Blocked");
        File file=new File(new File(getFilesDir(),"fonts"),filename);
        HashMap<String,String> headers=new HashMap<>();
        headers.put("Cache-Control","private, max-age=31536000, immutable");
        headers.put("X-Content-Type-Options","nosniff");
        return new WebResourceResponse(fontMime(filename),null,200,"OK",headers,new FileInputStream(file));
      }
      if(path.startsWith("/audio/")){
        String filename=path.substring("/audio/".length());
        if(!filename.matches("[a-f0-9]{64}\\.(m4a|webm|ogg|mp3|wav)"))return errorResponse(403,"Blocked");
        File file=new File(new File(getFilesDir(),"audio"),filename);
        if(!file.isFile())return errorResponse(404,"Not Found");
        return rangedFileResponse(file,audioMime(filename),request.getRequestHeaders());
      }
      String mime=path.endsWith(".html")?"text/html":path.endsWith(".css")?"text/css":path.endsWith(".js")||path.endsWith(".mjs")?"text/javascript":path.endsWith(".json")?"application/json":path.endsWith(".svg")?"image/svg+xml":path.endsWith(".png")?"image/png":path.endsWith(".woff2")?"font/woff2":path.endsWith(".ttf")||path.endsWith(".otf")?fontMime(path):"text/plain";
      HashMap<String,String> headers=new HashMap<>();headers.put("Cache-Control","no-store");headers.put("X-Content-Type-Options","nosniff");
      return new WebResourceResponse(mime,"UTF-8",200,"OK",headers,getAssets().open("web/"+path.substring(1)));
    }catch(Exception error){return errorResponse(404,"Not Found");}
  }
  private WebResourceResponse rangedFileResponse(File file,String mime,Map<String,String> requestHeaders)throws IOException{
    long total=file.length();
    if(total<=0)return errorResponse(404,"Not Found");
    HashMap<String,String> headers=new HashMap<>();
    headers.put("Accept-Ranges","bytes");
    headers.put("Cache-Control","private, max-age=31536000, immutable");
    headers.put("X-Content-Type-Options","nosniff");
    String rangeHeader=null;
    if(requestHeaders!=null){
      for(Map.Entry<String,String> entry:requestHeaders.entrySet()){
        if("range".equalsIgnoreCase(entry.getKey())){rangeHeader=entry.getValue();break;}
      }
    }
    if(rangeHeader==null||!rangeHeader.trim().toLowerCase(Locale.ROOT).startsWith("bytes=")){
      headers.put("Content-Length",Long.toString(total));
      return new WebResourceResponse(mime,null,200,"OK",headers,new FileInputStream(file));
    }
    String spec=rangeHeader.trim().substring(6).split(",")[0].trim();
    int dash=spec.indexOf('-');
    long start=-1L,end=-1L;
    boolean valid=dash>=0;
    if(valid){
      String startPart=spec.substring(0,dash).trim(),endPart=spec.substring(dash+1).trim();
      try{
        if(startPart.isEmpty()){
          if(endPart.isEmpty())valid=false;
          else{long suffix=Long.parseLong(endPart);if(suffix<=0)valid=false;else{start=Math.max(0L,total-suffix);end=total-1;}}
        }else{
          start=Long.parseLong(startPart);
          end=endPart.isEmpty()?total-1:Long.parseLong(endPart);
        }
      }catch(NumberFormatException ignored){valid=false;}
    }
    if(!valid||start<0||start>=total||end<start){
      HashMap<String,String> errHeaders=new HashMap<>();
      errHeaders.put("Accept-Ranges","bytes");
      errHeaders.put("Content-Range","bytes */"+total);
      return new WebResourceResponse("text/plain","UTF-8",416,"Range Not Satisfiable",errHeaders,new ByteArrayInputStream(new byte[0]));
    }
    if(end>=total)end=total-1;
    long length=end-start+1;
    headers.put("Content-Range","bytes "+start+"-"+end+"/"+total);
    headers.put("Content-Length",Long.toString(length));
    return new WebResourceResponse(mime,null,206,"Partial Content",headers,new RangeFileInputStream(file,start,length));
  }
  private static final class RangeFileInputStream extends InputStream {
    private final RandomAccessFile raf;
    private long remaining;
    RangeFileInputStream(File file,long start,long length)throws IOException{
      raf=new RandomAccessFile(file,"r");
      try{raf.seek(start);}catch(IOException error){try{raf.close();}catch(IOException ignored){}throw error;}
      remaining=length;
    }
    @Override public int read()throws IOException{if(remaining<=0)return -1;int b=raf.read();if(b>=0)remaining--;return b;}
    @Override public int read(byte[] buf,int off,int len)throws IOException{if(len==0)return 0;if(remaining<=0)return -1;int n=raf.read(buf,off,(int)Math.min(len,remaining));if(n>0)remaining-=n;return n;}
    @Override public int available(){return (int)Math.min(Integer.MAX_VALUE,Math.max(0L,remaining));}
    @Override public void close()throws IOException{raf.close();}
  }
  private String fontMime(String path){return path.endsWith(".ttf")?"font/ttf":"font/otf";}
  private String audioMime(String path){return path.endsWith(".m4a")?"audio/mp4":path.endsWith(".mp3")?"audio/mpeg":path.endsWith(".wav")?"audio/wav":path.endsWith(".ogg")?"audio/ogg":"audio/webm";}
  private WebResourceResponse errorResponse(int status,String reason){return new WebResourceResponse("text/plain","UTF-8",status,reason,new HashMap<>(),new ByteArrayInputStream(reason.getBytes(StandardCharsets.UTF_8)));}
  private JSONObject validWorkspace(String raw)throws Exception{JSONObject value=new JSONObject(raw);if(value.optInt("schemaVersion")!=1||!(value.opt("songs") instanceof JSONArray))throw new Exception("作品数据格式无效");return value;}
  private void atomicWrite(File file,byte[] bytes)throws Exception{AtomicFile target=new AtomicFile(file);FileOutputStream stream=null;try{stream=target.startWrite();stream.write(bytes);target.finishWrite(stream);}catch(Exception error){if(stream!=null)target.failWrite(stream);throw error;}}
  private String readText(File file)throws Exception{return new String(new AtomicFile(file).readFully(),StandardCharsets.UTF_8);}
  private byte[] readBytes(File file)throws Exception{return new AtomicFile(file).readFully();}
  private File pictureFile(String id)throws Exception{
    if(id==null||!id.matches("[a-f0-9]{64}"))throw new Exception("配图引用无效");
    return new File(new File(getFilesDir(),"pictures"),id+".jpg");
  }
  private String sha256Hex(byte[] bytes)throws Exception{
    byte[] digest=MessageDigest.getInstance("SHA-256").digest(bytes);
    StringBuilder out=new StringBuilder(64);
    for(byte b:digest){out.append(Character.forDigit((b>>4)&15,16));out.append(Character.forDigit(b&15,16));}
    return out.toString();
  }
  private boolean matchesDigest(String id,byte[] bytes)throws Exception{
    byte[] digest=MessageDigest.getInstance("SHA-256").digest(bytes);
    for(int i=0;i<digest.length;i++)
      if(Character.digit(id.charAt(i*2),16)!=(digest[i]>>4&15)||Character.digit(id.charAt(i*2+1),16)!=(digest[i]&15))return false;
    return true;
  }
  private void releaseRecorder(boolean deleteTemp){
    synchronized(audioLock){
      if(recorder!=null){
        try{recorder.stop();}catch(Exception ignored){}
        try{recorder.release();}catch(Exception ignored){}
        recorder=null;
      }
      if(deleteTemp&&recordingFile!=null){recordingFile.delete();recordingFile=null;}
      recordingStartedAt=0L;
    }
  }
  private String fail(Exception error){JSONObject result=new JSONObject();try{result.put("ok",false);result.put("error",error.getMessage()==null?"本机操作未完成，请重试。":error.getMessage());}catch(Exception ignored){}return result.toString();}

  public final class Bridge {
    @JavascriptInterface public String readWorkspace(){synchronized(workspaceLock){try{File current=new File(getFilesDir(),"workspace.json"),previous=new File(getFilesDir(),"workspace.previous.json");JSONObject result=new JSONObject();result.put("ok",true);try{result.put("workspace",validWorkspace(readText(current)));}catch(Exception error){if(!current.exists()&&!new File(current.getPath()+".bak").exists()&&!previous.exists()){result.put("workspace",JSONObject.NULL);}else{result.put("workspace",validWorkspace(readText(previous)));result.put("recovered",true);}}return result.toString();}catch(Exception error){return fail(new Exception("作品和备份未能读取，请保留应用数据，不要卸载。"));}}}
    @JavascriptInterface public String writeWorkspace(String raw){synchronized(workspaceLock){try{byte[] bytes=raw.getBytes(StandardCharsets.UTF_8);if(bytes.length>32*1024*1024)throw new Exception("作品库过大，请先导出整理。");validWorkspace(raw);File current=new File(getFilesDir(),"workspace.json"),previous=new File(getFilesDir(),"workspace.previous.json");String old=null;try{String candidate=readText(current);validWorkspace(candidate);old=candidate;}catch(Exception unreadable){}if(old!=null)atomicWrite(previous,old.getBytes(StandardCharsets.UTF_8));atomicWrite(current,bytes);return "{\"ok\":true}";}catch(Exception error){return fail(error);}}}
    @JavascriptInterface public String writePicture(String id,String encoded){
      synchronized(workspaceLock){
        try{
          File file=pictureFile(id);
          if(encoded==null||encoded.length()>((MAX_PICTURE+2)/3)*4)throw new Exception("图片过大。");
          byte[] bytes=Base64.decode(encoded,Base64.NO_WRAP);
          if(bytes.length<12||bytes.length>MAX_PICTURE||(bytes[0]&255)!=255||(bytes[1]&255)!=216||
             (bytes[bytes.length-2]&255)!=255||(bytes[bytes.length-1]&255)!=217||!matchesDigest(id,bytes))
            throw new Exception("配图文件校验失败。");
          File directory=file.getParentFile();
          if(!directory.isDirectory()&&!directory.mkdirs())throw new Exception("无法创建配图目录。");
          atomicWrite(file,bytes);
          return "{\"ok\":true}";
        }catch(Exception error){return fail(error);}
      }
    }
    @JavascriptInterface public String writeFont(String id,String extension,String encoded){
      synchronized(workspaceLock){
        try{
          if(id==null||!id.matches("[a-f0-9]{64}")||!("ttf".equals(extension)||"otf".equals(extension))||
              encoded==null||encoded.length()>((MAX_FONT_BYTES+2)/3)*4)throw new Exception("字体格式无效或文件过大。");
          byte[] bytes=Base64.decode(encoded,Base64.NO_WRAP);
          if(bytes.length<28||bytes.length>MAX_FONT_BYTES||!matchesDigest(id,bytes))
            throw new Exception("字体文件校验失败。");
          int signature=java.nio.ByteBuffer.wrap(bytes).getInt();
          if(signature!=("ttf".equals(extension)?0x00010000:0x4f54544f))
            throw new Exception("字体文件格式不匹配。");
          File directory=new File(getFilesDir(),"fonts");
          if(!directory.isDirectory()&&!directory.mkdirs())throw new Exception("无法创建本机字体目录。");
          atomicWrite(new File(directory,id+"."+extension),bytes);
          return "{\"ok\":true}";
        }catch(Exception error){return fail(error);}
      }
    }
    @JavascriptInterface public String writeAudio(String id,String extension,String encoded){
      synchronized(workspaceLock){
        try{
          if(id==null||!id.matches("[a-f0-9]{64}")||!("m4a".equals(extension)||"webm".equals(extension)||"ogg".equals(extension)||"mp3".equals(extension)||"wav".equals(extension))||
              encoded==null||encoded.length()>((MAX_AUDIO_BYTES+2)/3)*4)throw new Exception("语音或伴奏格式无效或文件过大。");
          byte[] bytes=Base64.decode(encoded,Base64.NO_WRAP);
          if(bytes.length<32||bytes.length>MAX_AUDIO_BYTES||!matchesDigest(id,bytes))
            throw new Exception("语音文件校验失败。");
          File directory=new File(getFilesDir(),"audio");
          if(!directory.isDirectory()&&!directory.mkdirs())throw new Exception("无法创建语音目录。");
          atomicWrite(new File(directory,id+"."+extension),bytes);
          return "{\"ok\":true}";
        }catch(Exception error){return fail(error);}
      }
    }
    @JavascriptInterface public String startAudioRecord(){
      synchronized(audioLock){
        try{
          if(checkSelfPermission(Manifest.permission.RECORD_AUDIO)!=PackageManager.PERMISSION_GRANTED){
            runOnUiThread(()->requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO},REQ_AUDIO));
            return "{\"ok\":false,\"permission\":true,\"error\":\"请先允许麦克风权限后再录音。\"}";
          }
          releaseRecorder(true);
          File temp=File.createTempFile("memo-",".m4a",getCacheDir());
          MediaRecorder mr=Build.VERSION.SDK_INT>=31?new MediaRecorder(MainActivity.this):new MediaRecorder();
          mr.setAudioSource(MediaRecorder.AudioSource.MIC);
          mr.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4);
          mr.setAudioEncoder(MediaRecorder.AudioEncoder.AAC);
          mr.setAudioEncodingBitRate(64000);
          mr.setAudioSamplingRate(44100);
          mr.setOutputFile(temp.getAbsolutePath());
          mr.prepare();
          mr.start();
          recorder=mr;
          recordingFile=temp;
          recordingStartedAt=System.currentTimeMillis();
          return "{\"ok\":true}";
        }catch(Exception error){
          releaseRecorder(true);
          return fail(new Exception("未能启动录音，请检查麦克风占用情况。"));
        }
      }
    }
    @JavascriptInterface public String stopAudioRecord(){
      synchronized(audioLock){
        try{
          if(recorder==null||recordingFile==null)throw new Exception("当前没有进行中的录音。");
          long duration=Math.max(0L,System.currentTimeMillis()-recordingStartedAt);
          File temp=recordingFile;
          try{recorder.stop();}finally{
            try{recorder.release();}catch(Exception ignored){}
            recorder=null;recordingFile=null;recordingStartedAt=0L;
          }
          byte[] bytes=readBytes(temp);
          temp.delete();
          if(bytes.length<32||bytes.length>MAX_AUDIO_BYTES)throw new Exception("录音过短或超过 20 MB 限制。");
          String id=sha256Hex(bytes);
          File directory=new File(getFilesDir(),"audio");
          if(!directory.isDirectory()&&!directory.mkdirs())throw new Exception("无法创建语音目录。");
          atomicWrite(new File(directory,id+".m4a"),bytes);
          JSONObject result=new JSONObject();
          result.put("ok",true);result.put("id",id);result.put("ext","m4a");result.put("durationMs",duration);
          return result.toString();
        }catch(Exception error){
          releaseRecorder(true);
          return fail(error);
        }
      }
    }
    @JavascriptInterface public String cancelAudioRecord(){
      releaseRecorder(true);
      return "{\"ok\":true}";
    }
    @JavascriptInterface public void exportDocument(String id,String filename,String mime,String content){
      runOnUiThread(()->{
        if(exportId!=null){exportResult(id,false,false,"另一项文件保存正在进行。");return;}
        if("image/png".equals(mime)&&content.length()>((MAX_POSTER_BYTES+2)/3)*4){
          exportResult(id,false,false,"海报文件过大。");return;
        }
        exportId=id;exportContent=content;exportMime=mime;
        Intent intent=new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType(mime);
        intent.putExtra(Intent.EXTRA_TITLE,filename);
        try{startActivityForResult(intent,PICK_EXPORT);}
        catch(Exception error){exportResult(id,false,false,"无法打开文件保存窗口。");exportId=null;exportContent=null;exportMime=null;}
      });
    }
  }
  @Override public void onRequestPermissionsResult(int requestCode,String[] permissions,int[] grantResults){
    super.onRequestPermissionsResult(requestCode,permissions,grantResults);
    if(requestCode==REQ_AUDIO){
      boolean granted=grantResults.length>0&&grantResults[0]==PackageManager.PERMISSION_GRANTED;
      web.evaluateJavascript("window.dispatchEvent(new CustomEvent('shihetan-audio-permission',{detail:{granted:"+granted+"}}));",null);
    }
  }
  private void exportResult(String id,boolean ok,boolean cancelled,String error){try{JSONObject detail=new JSONObject();detail.put("id",id);detail.put("ok",ok);detail.put("cancelled",cancelled);if(error!=null)detail.put("error",error);web.evaluateJavascript("window.dispatchEvent(new CustomEvent('shihetan-export',{detail:"+detail.toString()+"}));",null);}catch(Exception ignored){}}
  @Override protected void onActivityResult(int request,int result,Intent data){
    super.onActivityResult(request,result,data);
    if(request==PICK_IMPORT){
      if(importCallback!=null)importCallback.onReceiveValue(result==RESULT_OK&&data!=null&&data.getData()!=null?new Uri[]{data.getData()}:null);
      importCallback=null;
    }else if(request==PICK_EXPORT&&exportId!=null){
      String id=exportId,content=exportContent,mime=exportMime;
      exportId=null;exportContent=null;exportMime=null;
      if(result!=RESULT_OK||data==null||data.getData()==null){exportResult(id,false,true,null);return;}
      Uri uri=data.getData();
      new Thread(()->{
        try(OutputStream stream=getContentResolver().openOutputStream(uri,"wt")){
          if(stream==null)throw new Exception("无法写入所选文件");
          byte[] bytes="image/png".equals(mime)?Base64.decode(content,Base64.NO_WRAP):content.getBytes(StandardCharsets.UTF_8);
          stream.write(bytes);stream.flush();
          runOnUiThread(()->exportResult(id,true,false,null));
        }catch(Exception error){runOnUiThread(()->exportResult(id,false,false,"文件未保存，请重新选择位置。"));}
      },"shihetan-export").start();
    }
  }
  @Override public void onBackPressed(){web.evaluateJavascript("Boolean(window.shihetanBack && window.shihetanBack())",value->{if(!"true".equals(value))MainActivity.super.onBackPressed();});}
  @Override protected void onPause(){releaseRecorder(true);web.evaluateJavascript("window.dispatchEvent(new Event('shihetan-pause'))",null);web.onPause();super.onPause();}
  @Override protected void onResume(){super.onResume();if(web!=null)web.onResume();}
  @Override protected void onDestroy(){releaseRecorder(true);if(importCallback!=null)importCallback.onReceiveValue(null);if(web!=null){web.removeJavascriptInterface("ShiheTan");web.destroy();}super.onDestroy();}
}
