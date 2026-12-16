#!/bin/bash
GET_MSP_PID=`ps -ef |grep MSP_S |grep -v grep`

function stop()
{
	for i in {0..100}
	do
		GET_MSP_PID=`ps -ef |grep "/opt/MSP_SDK/MSP_S" |grep -v grep`
		if [ "$GET_MSP_PID" != "" ]; then                                                                                                                                                                                             
			ps -ef |grep "/opt/MSP_SDK/MSP_S" |grep -v grep |awk 'END{print $2}' |xargs kill -9
		else
			return;
		fi
		sleep 1
	done
}

stop	
GET_MSP_PID=`ps -ef |grep MSP_S |grep -v grep |awk 'END{print $2}'`
if [ "$GET_MSP_PID" != "" ]; then                                                                                                                                                                                             
	echo "MSP_S is runnig, PID=$GET_MSP_PID."	
else
	echo "MSP_S is stoped."
fi

