#include "logsrv.h"


BOOST_LOG_ATTRIBUTE_KEYWORD(severity, "Severity", severity_level)
BOOST_LOG_ATTRIBUTE_KEYWORD(channel, "Channel", std::string)

typedef sinks::synchronous_sink< sinks::text_file_backend > file_sink;

using namespace std;
severity_level logLevel = debug;

typedef struct
{
	boost::shared_ptr<file_sink> fileSink;
	severity_level sevLevel;
}LOG_MODULE_INFO;

typedef map<string, LOG_MODULE_INFO*> LOG_MODULE_MAP;


static LOG_MODULE_MAP LogModule;

BOOST_LOG_INLINE_GLOBAL_LOGGER_INIT(ClientLog, LogType)
{
	// Specify the channel name on construction, similarly as with the channel_logger
	return LogType(keywords::channel = "client");
}

bool LogFilter(logging::value_ref< severity_level, tag::severity > const& level,
	logging::value_ref< std::string, tag::channel > const& chan, std::string moduleName)
{
	if (moduleName != chan.get())
	{
		return false;
	}
	LOG_MODULE_MAP::iterator it = LogModule.find(chan.get());

	if (it == LogModule.end())
	{		
		return false;
	}
	return level.get() >= it->second->sevLevel;
}

boost::shared_ptr<file_sink> AddFileSink(const std::string dir, const std::string moduleName)
{
	boost::shared_ptr<file_sink>sink( new file_sink(
		keywords::open_mode = std::ios_base::app | std::ios_base::out,
		keywords::file_name = dir + "/" + moduleName + "%Y%m%d_%N.log",
		keywords::rotation_size = 20*1024* 1024,
        keywords::time_based_rotation = sinks::file::rotation_at_time_point(12, 0, 0)));

	// Set up where the rotated files will be stored
	sink->locked_backend()->set_file_collector(sinks::file::make_collector(
		keywords::target = dir,                          // where to store rotated files
		keywords::max_size = 1000 * 1024 * 1024,              // maximum total size of the stored files, in bytes
		keywords::min_free_space = 100 * 1024 * 1024,       // minimum free space on the drive, in bytes
		keywords::max_files = 40                           // maximum number of stored files
	));

	// Upon restart, scan the target directory for files matching the file_name pattern
	sink->locked_backend()->scan_for_files();
	sink->set_formatter
	(
		expr::stream
		<< "[" << expr::format_date_time< boost::posix_time::ptime >("TimeStamp", "%Y-%m-%d %H:%M:%S.%f") << "]-["
		<< expr::attr< boost::log::aux::thread::id >("ThreadID") << "]-"
		<< expr::smessage
	);
	//sink->set_filter(channel == moduleName && LogModule[moduleName] != NULL && severity >= LogModule[moduleName]->sevLevel);
	sink->set_filter(boost::phoenix::bind(LogFilter, severity.or_none(), channel.or_none(), moduleName));
	sink->locked_backend()->auto_flush(true);//使日志实时更新
	logging::core::get()->add_sink(sink);
	return sink;
}

void LogInit()
{
	logging::add_common_attributes();
}

void ClientLogOut(int level, std::string msg)
{
	severity_level lev = (severity_level)level;
	std::string levelStr = "INFO";
	switch (lev)
	{
	case debug:
		levelStr = "DEBUG";
		break;
	case info:
		levelStr = "INFO";
		break;
	case warning:
		levelStr = "WARN";
		break;
	case error:
		levelStr = "ERROR";
		break;
	case critical:
		levelStr = "FATAL";
		break;
	default:
		break;
	}
	if (logLevel <= lev) {
		BOOST_LOG_SEV(ClientLog::get(), lev) << "[" << levelStr << "]: " << msg;
	}
}


void AddLogModule(const std::string moduleName, const std::string dir)
{
	LOG_MODULE_MAP::iterator it = LogModule.find(moduleName);

	if (it != LogModule.end())
	{
		return;
	}
	LOG_MODULE_INFO *md = new LOG_MODULE_INFO;
	
	auto sink = AddFileSink(dir, moduleName);
	if (sink != NULL)
	{
		md->fileSink = sink;
        md->sevLevel = logLevel;
		LogModule.insert(LOG_MODULE_MAP::value_type(moduleName, md));
	}
	return;
}

