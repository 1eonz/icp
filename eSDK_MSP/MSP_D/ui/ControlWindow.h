#ifndef CONTROL_WINDOW_H
#define CONTROL_WINDOW_H

#include "UiHelper.h"
#include "CButton.h"

class ControlWindow
{
public:
	ControlWindow(long);

	void Create(LPCWSTR lpClassName, HWND hWndParent);
	void UpdatePos();
	void Show();
	void Hide();
private:
	void PrepareUI(LPCWSTR lpClassName);
	void PrepareBtnCallback();
public:
	long OldWindowProc;
	WNDPROC lpfnOldProc;
	CButton minBtn;
	CButton maxBtn;
	CButton closeBtn;
	bool isFocus;
private:
	int width;
	int height;
	HWND parentHwnd;
	HWND hwnd;
	long id;
	
};
#endif // !CONTROL_WINDOW_H
