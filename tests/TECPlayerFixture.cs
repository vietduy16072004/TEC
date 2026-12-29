using System;
using System.Windows.Forms;
class Player : Form {
 [STAThread] static void Main(){
 var form=new Player{Text="TEC media UI test",Width=240,Height=130};
 var button=new Button{Text="Play",Dock=DockStyle.Fill};
 int i=0;
 button.Click+=(s,e)=>{if(++i==2)button.Text="Ph\u00e1t";if(i==3)form.Close();};
 form.Controls.Add(button);
 var timer=new Timer{Interval=24000}; timer.Tick+=(s,e)=>form.Close(); timer.Start();
 Application.Run(form);
 }
}
