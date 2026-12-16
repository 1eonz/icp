//
// Created by p00451414 on 2019/6/28.
//

#ifndef ESDK_MSP_BORDERLESSWINDOW_H
#define ESDK_MSP_BORDERLESSWINDOW_H
#pragma once

#include <memory>
#include <string>
#include "ControlWindow.h"
#include "ui/UiHelper.h"

void RegisterWindowClass();

enum WindowDataTag {
	ModifyWindow = 0
};

class BorderlessWindow {
public:
	BorderlessWindow(std::string, int, int, int, int, long);

	auto set_borderless(bool enabled) -> void;

	auto set_borderless_shadow(bool enabled) -> void;

	auto HandleMsg(MSG& msg) -> void;
	unique_handle handle;
public:
	auto hit_test(POINT cursor) const->LRESULT;

	bool borderless = true; // is the window currently borderless
	bool borderless_resize = true; // should the window allow resizing by dragging the borders while borderless
	bool borderless_drag = true; // should the window allow moving my dragging the client area
	bool borderless_shadow = true; // should the window display a native aero shadow while borderless

	long id;
	ControlWindow controlWindow;
	bool isFocus;
};


#endif //ESDK_MSP_BORDERLESSWINDOW_H
