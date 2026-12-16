; 脚本由 Inno Setup 脚本向导 生成！
; 有关创建 Inno Setup 脚本文件的详细资料请查阅帮助文档！

#define MyAppName "MSP"
#define MyAppVersion "1.0"
#define MyAppPublisher "Huawei"
#define MyAppURL "http://www.huawei.com/"
#define MyAppExeName "MSP_D.exe"

[Setup]
; 注: AppId的值为单独标识该应用程序。
; 不要为其他安装程序使用相同的AppId值。
; (生成新的GUID，点击 工具|在IDE中生成GUID。)
AppId=159DE6FE-4A3A-4F6F-9B5C-0EC0673FC353
AppName={#MyAppName}
AppVersion={#MyAppVersion}
;AppVerName={#MyAppName} {#MyAppVersion}
AppPublisher={#MyAppPublisher}
AppPublisherURL={#MyAppURL}
AppSupportURL={#MyAppURL}
AppUpdatesURL={#MyAppURL}
DefaultDirName=C:\MSP\
DefaultGroupName={#MyAppName}
OutputBaseFilename=MSP_Install
Compression=lzma
SolidCompression=yes



[Languages]
Name: "chinesesimp"; MessagesFile: "compiler:Default.isl"
Name: "english"; MessagesFile: "compiler:Languages\English.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: checkablealone
Name: "startupicon"; Description: "{cm:startWithBoot}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: checkablealone

[Files]
Source: "D:\Code\MSP\eSDK_ICP\Source\eSDK_MSP\vs-cmake-build\build\x86-Release\Product\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs;
Source: "D:\Code\MSP\eSDK_ICP\Source\eSDK_MSP\vs-cmake-build\build\x86-Release\Product\MSP_Config.ini"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs;AfterInstall: MyAfterInstall;
; 注意: 不要在任何共享系统文件上使用“Flags: ignoreversion”

[Setup]
Uninstallable=yes
UninstallDisplayName=Uninstall {#MyAppName}


[Icons]
Name: "{group}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"
Name: "{commondesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; Tasks: desktopicon
Name: "{userstartup}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; Tasks: startupicon
Name: "{group}\Uninstall"; Filename: "{app}\unins000.exe"

[Run]
Filename: "{app}\{#MyAppExeName}"; Description: "{cm:LaunchProgram,{#StringChange(MyAppName, '&', '&&')}}"; Flags: nowait postinstall skipifsilent


[UninstallDelete]
Type: filesandordirs; Name: “{app}”

;删除快捷方式
Type: filesandordirs; Name:"{group}*"

;安装前删除
[InstallDelete]
Type: filesandordirs; Name: “{app}\temp”
Type: filesandordirs; Name: “{app}\unins000.dat”
Type: filesandordirs; Name: “{app}\unins000.exe”

[CustomMessages]
english.startWithBoot=Start With Boot

chinesesimp.startWithBoot=开机自启动


[Code]


var 
  installCertBatPath,modifyHostCertBatPath:String;
  ResultCode:Integer;
  crtPath:String;
  destPath:String;
  keyPath:String;
  myPage:TwizardPage;
  edIP2,edHost1,edHost2:TEdit;
  lbl1,lbl2: TNewStaticText;
  lblIP1,lblIP2,lblHost1,lblHost2:TNewStaticText;
  languageName:String;
  iniPath:String;
  localIP,serverIP,localHost,serverHost:String;
  hasPrivilege:Boolean;
  fileNames:String;

procedure DoInstall(const CertFileNames:String);
var 
   i, p: Integer;
   temp,text:String;
   
 begin
   i:=0;
   text:=CertFileNames;
   repeat
     p := Pos(',',text);
     

     if (p>0) then
        begin 
            temp:= Copy(text, 1, p-1);            
            text:=Copy(text, p + 1, Length(text));
            i:=i+1;
        end
     else 
        begin
         temp:=text; 
         text:='';
         end
     if not (Length(temp)=0) then          
         Exec(installCertBatPath, temp, '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
    until Length(text)=0;   
 end;
procedure MyAfterInstall();
begin
  
  keyPath:=ExpandConstant('{src}\sdktools\'+GetIniString('Websocket','key','server.key',iniPath));
  //MsgBox(keyPath,mbConfirmation, MB_OK);
  crtPath:=ExpandConstant('{src}\sdktools\'+GetIniString('Websocket','cert','server.pem',iniPath));
  //MsgBox(crtPath,mbConfirmation, MB_OK);
  modifyHostCertBatPath:= ExpandConstant('{src}\sdktools\modifyHost.bat');
  installCertBatPath:=  ExpandConstant('{src}\sdktools\install.bat');
  destPath:=ExpandConstant('{app}\cert\');

  if ('chinese'=languageName) then
  begin
    SetIniInt('LAN','language',1,iniPath);
  end
  else
  begin
    SetIniInt('LAN','language',2,iniPath);
  end;

  Exec('cmd.exe', '/c mkdir cert ','', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  DoInstall(fileNames);
 

  if(hasPrivilege) then
    begin
      SetIniString('DNS1','host',edHost1.Text,iniPath);
      SetIniString('DNS2','ip',edIP2.Text,iniPath);
      SetIniString('DNS2','host',edHost2.Text,iniPath);
      Exec(modifyHostCertBatPath, ' '+localIP+' '+edHost1.Text+' '+edIP2.Text+' '+edHost2.Text+' ', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
    end
  else
    Exec(modifyHostCertBatPath, ' '+localIP+' '+localHost+' '+serverIP+' '+serverHost+' ', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);

  Exec('cmd.exe', '/c copy /y '+crtPath+' '+destPath+'server.pem','', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Exec('cmd.exe', '/c copy /y '+keyPath+' '+destPath+'server.key','', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Exec('cmd.exe', '/c copy /y '+iniPath+' '+ExpandConstant('{app}'),'', SW_HIDE, ewWaitUntilTerminated, ResultCode);
end;

procedure Key_Form_KeyChange(Sender: TObject);
begin
if((length(edIP2.Text) <= 0) or (length(edHost2.Text) <= 0)) then
  WizardForm.NextButton.Enabled := False
else
  WizardForm.NextButton.Enabled := True;
end;

function InitializeSetup():Boolean;
var sdktoolsWarningMsg:String;
begin
   languageName:=ActiveLanguage();
  if 'chinese'=languageName then
  sdktoolsWarningMsg:='请检查文件夹sdktools是否存在'; 
  else
  sdktoolsWarningMsg:='Please ensure that directory sdktools exists!'

  Result:= DirExists(ExpandConstant(ExpandConstant('{src}\sdktools')));
  if Result=False then

      MsgBox(sdktoolsWarningMsg,mbConfirmation, MB_OK)
      
end;

procedure InitializeWizard();
begin 
  Exec('cmd.exe', '/c taskkill /F /IM MSP_D.exe','', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Exec('cmd.exe', '/c taskkill /F /IM MSP_S.exe','', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  iniPath:=ExpandConstant('{src}\sdktools\MSP_Config.ini');
  hasPrivilege:= (GetIniString('Privilege','flag','false',iniPath)='true');
  fileNames:= GetIniString('Cert','files','',iniPath);
  
  localIP:=GetIniString('DNS1','ip','127.0.0.1',iniPath);
   serverIP:= GetIniString('DNS2','ip','10.120.224.229',iniPath);
   localHost:= GetIniString('DNS1','host','localhost.cloudicp.huawei.com',iniPath);
   serverHost:= GetIniString('DNS2','host','sdkserver.cloudicp.huawei.com',iniPath);
  if 'chinese'=languageName then
    myPage:=CreateCustomPage(wpInfoBefore,'注意事项','1.请将证书和公钥放置到sdktools目录下，并修改MSP_Config.ini  2.请修改如下Host和IP信息');
  else
    myPage:=CreateCustomPage(wpInfoBefore,'TIPS','1.Please put ssl certifications and keys into sdktools directory, and modify MSP_Config.ini. 2.Please modify following host and ip.')
    
  lbl1 := TNewStaticText.Create(myPage);
  lbl1.Left := ScaleX(5);
  lbl1.Top := ScaleY(5);
  lbl1.Width := ScaleX(250);
  lbl1.Height := ScaleY(50);
  lbl1.Caption := 'IP';
  lbl1.Parent := myPage.Surface;

  lbl2 := TNewStaticText.Create(myPage);
  lbl2.Left := ScaleX(170);
  lbl2.Top := ScaleY(5);
  lbl2.Width := ScaleX(250);
  lbl2.Height := ScaleY(50);
  lbl2.Caption := 'Host';
  lbl2.Parent := myPage.Surface;

  lblIP1 := TNewStaticText.Create(myPage);
  lblIP1.Left := ScaleX(5);
  lblIP1.Top := ScaleY(30);
  lblIP1.Width := ScaleX(140);
  lblIP1.Height := ScaleY(20);
  lblIP1.Caption := localIP;
  lblIP1.Parent := myPage.Surface;

  if(not hasPrivilege) then
    begin

   lblHost1:=TNewStaticText.Create(myPage);
  lblHost1.Left :=ScaleX(170);
  lblHost1.Top:=ScaleY(30);
  lblHost1.Width:=ScaleX(200);
  lblHost1.Height:=ScaleY(20);
  lblHost1.Caption := localHost;
  lblHost1.Parent := myPage.Surface;


  lblIP2:=TNewStaticText.Create(myPage);
  lblIP2.Left := ScaleX(5);
  lblIP2.Top:=ScaleY(70);
  lblIP2.Width:=ScaleX(140);
  lblIP2.Height:=ScaleY(20);
  lblIP2.Caption := serverIP;
  lblIP2.Parent := myPage.Surface;


  lblHost2:=TNewStaticText.Create(myPage);
  lblHost2.Left := ScaleX(170);
  lblHost2.Top:=ScaleY(70);
  lblHost2.Width:=ScaleX(200);
  lblHost2.Height:=ScaleY(20);
  lblHost2.Caption := serverHost;
  lblHost2.Parent := myPage.Surface;



    end
  else
    begin 
    

  edHost1:=TEdit.Create(myPage);
  edHost1.Parent:=myPage.Surface;
  edHost1.Left := 170;
  edHost1.Top:=30;
  edHost1.Width:=200;
  edHost1.Height:=20;
  edHost1.Text :=  localHost;
  edHost1.OnChange := @Key_Form_KeyChange;


  edIP2:=TEdit.Create(myPage);
  edIP2.Parent:=myPage.Surface;
  edIP2.Left := 5;
  edIP2.Top:=70;
  edIP2.Width:=140;
  edIP2.Height:=20;
  edIP2.Text := serverIP;
  edIP2.OnChange := @Key_Form_KeyChange;


  edHost2:=TEdit.Create(myPage);
  edHost2.Parent:=myPage.Surface;
  edHost2.Left := 170;
  edHost2.Top:=70;
  edHost2.Width:=200;
  edHost2.Height:=20;
  edHost2.Text :=  serverHost;
  edHost2.OnChange := @Key_Form_KeyChange;

  end;
end;







 



